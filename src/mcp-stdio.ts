import { resolve } from "node:path";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { DEFAULT_PORT, detectRepoRoot, getDaemonBaseUrl } from "./config.ts";
import { createBoardMcpServer, HttpBoardClient } from "./mcp.ts";
import type { Board } from "./types.ts";

async function isDaemonHealthy(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(1200) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function ensureDaemonRunning(port = DEFAULT_PORT): Promise<string> {
  const baseUrl = getDaemonBaseUrl(port);
  if (await isDaemonHealthy(baseUrl)) {
    return baseUrl;
  }

  const cliPath = resolve(import.meta.dir, "cli.ts");
  console.error(`[agent-board] Daemon not detected at ${baseUrl}; auto-starting in background...`);

  const child = Bun.spawn([process.execPath, "run", cliPath, "up", "--port", String(port), "--no-open"], {
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
    detached: true,
  });
  child.unref();

  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (await isDaemonHealthy(baseUrl)) {
      console.error(`[agent-board] Daemon ready at ${baseUrl}`);
      return baseUrl;
    }
    await Bun.sleep(150);
  }
  throw new Error(`Timed out waiting for Agent Board daemon to start at ${baseUrl}`);
}

export async function runStdioBridge(opts: { boardId?: string; repoPath?: string; port?: number }): Promise<void> {
  const port = opts.port ?? DEFAULT_PORT;
  const baseUrl = await ensureDaemonRunning(port);
  const repoPath = opts.repoPath ? detectRepoRoot(opts.repoPath) : detectRepoRoot(process.cwd());

  const ensureRes = await fetch(`${baseUrl}/api/boards/ensure`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ board_id: opts.boardId, repo_path: repoPath }),
  });
  if (!ensureRes.ok) {
    throw new Error(`Failed to resolve board: HTTP ${ensureRes.status}`);
  }
  const { board } = (await ensureRes.json()) as { board: Board };

  console.error(`[agent-board] stdio MCP bridge connected -> board '${board.name}' (${board.id}) via ${baseUrl}`);
  await serveStdio(() =>
    createBoardMcpServer(new HttpBoardClient(baseUrl, board.id), `${board.name} (${board.id})`)
  );
}
