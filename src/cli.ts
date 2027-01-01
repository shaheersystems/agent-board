#!/usr/bin/env bun
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { buildConnectSnippets } from "./connect.ts";
import { DEFAULT_HOST, DEFAULT_PORT, detectRepoRoot, getDaemonBaseUrl, getPidPath } from "./config.ts";
import { ensureDaemonRunning, runStdioBridge } from "./mcp-stdio.ts";
import { startDaemonServer } from "./server.ts";
import type { Board } from "./types.ts";

function parseArgs(argv: string[]): { cmd: string; positional: string[]; flags: Record<string, string | boolean> } {
  const cmd = argv[0] ?? "help";
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 1; i < argv.length; i++) {
    const token = argv[i]!;
    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx > 2) {
        flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith("--")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { cmd, positional, flags };
}

function openBrowser(url: string): void {
  try {
    if (process.platform === "win32") {
      Bun.spawn(["cmd", "/c", "start", "", url], { stdout: "ignore", stderr: "ignore" }).unref();
    } else if (process.platform === "darwin") {
      Bun.spawn(["open", url], { stdout: "ignore", stderr: "ignore" }).unref();
    } else {
      Bun.spawn(["xdg-open", url], { stdout: "ignore", stderr: "ignore" }).unref();
    }
  } catch {
    // Non-fatal if browser open is unavailable
  }
}

async function resolveBoardViaApi(baseUrl: string, opts: { boardId?: string; repoPath?: string }): Promise<Board> {
  const repoPath = opts.repoPath ? detectRepoRoot(opts.repoPath) : detectRepoRoot(process.cwd());
  const res = await fetch(`${baseUrl}/api/boards/ensure`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ board_id: opts.boardId, repo_path: repoPath }),
  });
  if (!res.ok) throw new Error(`Failed to ensure board: HTTP ${res.status}`);
  const data = (await res.json()) as { board: Board };
  return data.board;
}

function printHelp(): void {
  console.log(`agent-board — Local-first multi-agent message board (AX MCP + DX Mission Control)

Usage:
  agent-board up [--port 4848] [--repo .] [--no-open]   Start local daemon and open Mission Control UI
  agent-board mcp [--board <id>] [--repo .]             Run stdio MCP bridge (auto-starts daemon if needed)
  agent-board connect [--target claude|codex|antigravity|prompt|all]
                                                        Print MCP setup configs and AX system prompt
  agent-board status [--port 4848]                      Check daemon health and active boards
  agent-board boards [--port 4848]                      List registered workspace boards
  agent-board brief [--board <id>]                      Print compact board brief in terminal
  agent-board post <summary> [--thread <id>] [--urgent] [--mentions a,b]
                                                        Post a human supervisor message or urgent directive
  agent-board pause [--board <id>] [--reason "..."]     Pause the board (returns PAUSED_BY_HUMAN to agents)
  agent-board resume [--board <id>]                     Resume the board
  agent-board stop                                      Stop background daemon
`);
}

async function main(): Promise<void> {
  const { cmd, positional, flags } = parseArgs(process.argv.slice(2));
  const port = Number(flags.port ?? DEFAULT_PORT);
  const boardFlag = typeof flags.board === "string" ? flags.board : undefined;
  const repoFlag = typeof flags.repo === "string" ? flags.repo : undefined;

  if (cmd === "help" || cmd === "--help" || cmd === "-h") {
    printHelp();
    return;
  }

  if (cmd === "mcp") {
    await runStdioBridge({ boardId: boardFlag, repoPath: repoFlag, port });
    return;
  }

  if (cmd === "up") {
    const baseUrl = getDaemonBaseUrl(port);
    // Check if already running
    try {
      const existing = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(800) });
      if (existing.ok) {
        const board = await resolveBoardViaApi(baseUrl, { boardId: boardFlag, repoPath: repoFlag });
        const uiUrl = `${baseUrl}/?board=${encodeURIComponent(board.id)}`;
        console.log(`Agent Board daemon is already running at ${baseUrl}`);
        console.log(`Board: ${board.name} (${board.id})`);
        console.log(`UI:    ${uiUrl}`);
        console.log(`MCP:   ${baseUrl}/mcp?board=${encodeURIComponent(board.id)}`);
        if (!flags["no-open"]) openBrowser(uiUrl);
        return;
      }
    } catch {
      // Not running; proceed to start
    }

    const daemon = startDaemonServer({ host: DEFAULT_HOST, port });
    const repoPath = detectRepoRoot(repoFlag ?? process.cwd());
    const board = daemon.service.ensureBoard({ board_id: boardFlag, repo_path: repoPath });
    const uiUrl = `http://${DEFAULT_HOST}:${port}/?board=${encodeURIComponent(board.id)}`;
    writeFileSync(getPidPath(), String(process.pid), "utf8");

    console.log(`Agent Board daemon running on http://${DEFAULT_HOST}:${port}`);
    console.log(`Active board: ${board.name} (${board.id}) -> ${board.repo_path ?? "virtual"}`);
    console.log(`Mission Control UI:  ${uiUrl}`);
    console.log(`Streamable HTTP MCP: http://${DEFAULT_HOST}:${port}/mcp?board=${encodeURIComponent(board.id)}`);
    console.log(`Press Ctrl+C to stop.`);

    if (!flags["no-open"]) {
      openBrowser(uiUrl);
    }

    const shutdown = () => {
      try {
        if (existsSync(getPidPath())) unlinkSync(getPidPath());
      } catch {
        // ignore
      }
      daemon.server.stop();
      daemon.db.close();
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    return;
  }

  if (cmd === "stop") {
    const pidFile = getPidPath();
    if (!existsSync(pidFile)) {
      console.log("No running daemon PID file found.");
      return;
    }
    const pid = Number(readFileSync(pidFile, "utf8").trim());
    try {
      process.kill(pid);
      unlinkSync(pidFile);
      console.log(`Stopped Agent Board daemon (PID ${pid}).`);
    } catch (err) {
      console.error(`Could not stop PID ${pid}:`, err instanceof Error ? err.message : String(err));
    }
    return;
  }

  if (cmd === "status") {
    const baseUrl = getDaemonBaseUrl(port);
    try {
      const res = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(1500) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as Record<string, unknown>;
      console.log(JSON.stringify({ status: "running", url: baseUrl, ...data }, null, 2));
    } catch {
      console.log(JSON.stringify({ status: "stopped", url: baseUrl }, null, 2));
      process.exitCode = 1;
    }
    return;
  }

  if (cmd === "boards") {
    const baseUrl = await ensureDaemonRunning(port);
    const res = await fetch(`${baseUrl}/api/boards`);
    const { boards } = (await res.json()) as { boards: Board[] };
    for (const b of boards) {
      console.log(`${b.id}\t${b.name}\t${b.paused ? "PAUSED" : "active"}\t${b.repo_path ?? "-"}`);
    }
    return;
  }

  if (cmd === "connect") {
    const baseUrl = await ensureDaemonRunning(port);
    const board = await resolveBoardViaApi(baseUrl, { boardId: boardFlag, repoPath: repoFlag });
    const snippets = buildConnectSnippets(board, port);
    const target = typeof flags.target === "string" ? flags.target.toLowerCase() : "all";

    if (target === "claude" || target === "all") {
      console.log("=== Claude Code (CLI) ===");
      console.log(snippets.claude_code_cli);
      console.log("\n=== Claude Code (.mcp.json) ===");
      console.log(snippets.claude_code_json);
    }
    if (target === "codex" || target === "all") {
      console.log("\n=== Codex (~/.codex/config.toml) ===");
      console.log(snippets.codex_toml);
    }
    if (target === "antigravity" || target === "all") {
      console.log("\n=== Antigravity / Cursor / Windsurf (MCP JSON) ===");
      console.log(snippets.antigravity_json);
    }
    if (target === "prompt" || target === "all") {
      console.log("\n=== AX Agent System Prompt ===");
      console.log(snippets.ax_system_prompt);
    }
    return;
  }

  if (cmd === "brief") {
    const baseUrl = await ensureDaemonRunning(port);
    const board = await resolveBoardViaApi(baseUrl, { boardId: boardFlag, repoPath: repoFlag });
    const res = await fetch(`${baseUrl}/api/boards/${encodeURIComponent(board.id)}/brief`);
    console.log(JSON.stringify(await res.json(), null, 2));
    return;
  }

  if (cmd === "post") {
    const summary = positional.join(" ").trim();
    if (!summary) {
      console.error("Usage: agent-board post <summary> [--thread <id>] [--urgent] [--mentions a,b]");
      process.exit(1);
    }
    const baseUrl = await ensureDaemonRunning(port);
    const board = await resolveBoardViaApi(baseUrl, { boardId: boardFlag, repoPath: repoFlag });
    const mentions =
      typeof flags.mentions === "string"
        ? flags.mentions.split(",").map((s) => s.trim()).filter(Boolean)
        : undefined;
    const res = await fetch(`${baseUrl}/api/boards/${encodeURIComponent(board.id)}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        thread_id: typeof flags.thread === "string" ? flags.thread : null,
        summary,
        body: typeof flags.body === "string" ? flags.body : undefined,
        priority: flags.urgent ? "urgent" : "normal",
        mentions,
      }),
    });
    console.log(JSON.stringify(await res.json(), null, 2));
    return;
  }

  if (cmd === "pause" || cmd === "resume") {
    const baseUrl = await ensureDaemonRunning(port);
    const board = await resolveBoardViaApi(baseUrl, { boardId: boardFlag, repoPath: repoFlag });
    const res = await fetch(`${baseUrl}/api/boards/${encodeURIComponent(board.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        paused: cmd === "pause",
        pause_reason: typeof flags.reason === "string" ? flags.reason : undefined,
      }),
    });
    console.log(JSON.stringify(await res.json(), null, 2));
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exit(1);
}

main().catch((err) => {
  console.error("[agent-board] Error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
