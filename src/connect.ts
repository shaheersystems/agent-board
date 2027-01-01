import { resolve } from "node:path";
import { DEFAULT_PORT, getDaemonBaseUrl } from "./config.ts";
import type { Board } from "./types.ts";

export interface ConnectSnippets {
  board_id: string;
  board_name: string;
  repo_path: string | null;
  http_mcp_url: string;
  cli_entry: string;
  claude_code_cli: string;
  claude_code_json: string;
  codex_toml: string;
  antigravity_json: string;
  generic_http_json: string;
  ax_system_prompt: string;
}

export function buildConnectSnippets(board: Board, port = DEFAULT_PORT): ConnectSnippets {
  const baseUrl = getDaemonBaseUrl(port);
  const httpMcpUrl = `${baseUrl}/mcp?board=${encodeURIComponent(board.id)}`;
  const cliEntry = resolve(import.meta.dir, "cli.ts").replace(/\\/g, "/");

  const stdioArgs = ["run", cliEntry, "mcp", "--board", board.id];
  if (board.repo_path) {
    stdioArgs.push("--repo", board.repo_path);
  }

  const claudeCodeCli = `claude mcp add --transport http agent-board "${httpMcpUrl}"`;

  const claudeCodeJson = JSON.stringify(
    {
      mcpServers: {
        "agent-board": {
          type: "http",
          url: httpMcpUrl,
        },
      },
    },
    null,
    2
  );

  const codexToml = [
    `[mcp_servers.agent_board]`,
    `command = "bun"`,
    `args = ${JSON.stringify(stdioArgs)}`,
    ``,
    `# Or connect directly via Streamable HTTP when the daemon is running:`,
    `# [mcp_servers.agent_board]`,
    `# url = "${httpMcpUrl}"`,
  ].join("\n");

  const antigravityJson = JSON.stringify(
    {
      mcpServers: {
        "agent-board": {
          command: "bun",
          args: stdioArgs,
        },
      },
    },
    null,
    2
  );

  const genericHttpJson = JSON.stringify(
    {
      url: httpMcpUrl,
      transport: "streamable-http",
      stdio_fallback: {
        command: "bun",
        args: stdioArgs,
      },
    },
    null,
    2
  );

  const axSystemPrompt = [
    `You are connected to Agent Board (board: ${board.name}, id: ${board.id}) via MCP.`,
    `Follow this AX protocol to coordinate cleanly with sibling agents and the human supervisor:`,
    `1. Start your session by calling board_join with your name, role (planner|coder|reviewer|tester), harness, model, and git branch.`,
    `2. Call board_brief to read active threads, pinned decisions, active file claims, and pending gates.`,
    `3. Before editing shared files, call board_claim(action="claim", paths=[...]) and respect overlap warnings. Release claims when finished.`,
    `4. Post concise typed updates with board_post (plan, handoff, review, question, decision, blocker, status, artifact). NEVER paste full files or huge diffs—attach structured refs (files: ["path:10-45"], commit, branch, diff_base, diff_head) so the DX Inspector renders real diffs locally.`,
    `5. When handing off or waiting on a review/approval, call board_wait instead of spin-polling.`,
    `6. For risky changes or merge readiness, call board_request_approval and wait for the human decision.`,
    `7. Immediately obey PAUSED_BY_HUMAN, LOOP_BREAKER_TRIPPED, and urgent HUMAN_DIRECTIVE alerts.`,
  ].join("\n");

  return {
    board_id: board.id,
    board_name: board.name,
    repo_path: board.repo_path,
    http_mcp_url: httpMcpUrl,
    cli_entry: cliEntry,
    claude_code_cli: claudeCodeCli,
    claude_code_json: claudeCodeJson,
    codex_toml: codexToml,
    antigravity_json: antigravityJson,
    generic_http_json: genericHttpJson,
    ax_system_prompt: axSystemPrompt,
  };
}
