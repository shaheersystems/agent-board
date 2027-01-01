import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { startDaemonServer } from "../src/server.ts";

const TEST_PORT = 4919;
const TEST_DB = join(tmpdir(), `agent-board-smoke-${Date.now()}.db`);
const REPO_ROOT = resolve(import.meta.dir, "..");

async function main() {
  console.log(`[smoke] Starting daemon on http://127.0.0.1:${TEST_PORT} (db: ${TEST_DB})`);
  const daemon = startDaemonServer({ host: "127.0.0.1", port: TEST_PORT, dbPath: TEST_DB });
  const baseUrl = `http://127.0.0.1:${TEST_PORT}`;

  try {
    // 1. Health, Next.js static export serving & board creation
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const uiRes = await fetch(`${baseUrl}/`);
    assert.equal(uiRes.status, 200);
    const uiHtml = await uiRes.text();
    assert.ok(uiHtml.includes("<title>Agent Board</title>"), "Expected Next.js rendered HTML title");
    assert.ok(uiHtml.includes("/_next/static/"), "Expected Next.js static bundle references");
    const assetMatch = uiHtml.match(/\/_next\/static\/[^"'\s]+\.(?:js|css)/);
    assert.ok(assetMatch, "Expected a _next/static JS or CSS asset URL");
    const assetRes = await fetch(`${baseUrl}${assetMatch[0]}`);
    assert.equal(assetRes.status, 200, `Expected 200 for ${assetMatch[0]}`);
    console.log(`[smoke] Next.js static export verified (${assetMatch[0]})`);
    const ensureRes = await fetch(`${baseUrl}/api/boards/ensure`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repo_path: REPO_ROOT }),
    });
    const { board } = (await ensureRes.json()) as { board: { id: string; name: string } };
    assert.ok(board.id, "Board ID should exist");
    console.log(`[smoke] Board ensured: ${board.name} (${board.id})`);

    // Lower loop threshold for testing the circuit breaker cleanly
    await fetch(`${baseUrl}/api/boards/${board.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ loop_threshold: 4 }),
    });

    // 2. Connect via Streamable HTTP MCP Client
    const mcpUrl = new URL(`${baseUrl}/mcp?board=${encodeURIComponent(board.id)}`);
    const httpClient = new Client({ name: "smoke-http-client", version: "0.1.0" });
    await httpClient.connect(new StreamableHTTPClientTransport(mcpUrl));

    const listed = await httpClient.listTools();
    const toolNames = listed.tools.map((t) => t.name).sort();
    assert.equal(toolNames.length, 9, `Expected 9 AX tools, got ${toolNames.length}: ${toolNames.join(", ")}`);
    console.log(`[smoke] Streamable HTTP MCP listed 9 tools: ${toolNames.join(", ")}`);

    // 3. Join two heterogeneous agents
    const coderJoin = await httpClient.callTool({
      name: "board_join",
      arguments: {
        name: "claude-coder",
        role: "coder",
        harness: "claude-code",
        model: "claude-sonnet-4",
        branch: "feat/oauth-pkce",
        response_format: "json",
      },
    });
    const coderId = (coderJoin.structuredContent as { agent_id: string }).agent_id;
    assert.ok(coderId.startsWith("ag_"));

    const reviewerJoin = await httpClient.callTool({
      name: "board_join",
      arguments: {
        name: "codex-reviewer",
        role: "reviewer",
        harness: "codex",
        model: "o3",
        branch: "feat/oauth-pkce",
        response_format: "json",
      },
    });
    const reviewerId = (reviewerJoin.structuredContent as { agent_id: string }).agent_id;
    assert.ok(reviewerId.startsWith("ag_"));
    console.log(`[smoke] Agents joined: coder=${coderId}, reviewer=${reviewerId}`);

    // 4. Create thread & test overlapping claims
    const threadRes = await httpClient.callTool({
      name: "board_create_thread",
      arguments: {
        agent_id: coderId,
        title: "Add OAuth PKCE flow",
        goal: "Implement PKCE verifier + tests and pass review",
        branch: "feat/oauth-pkce",
      },
    });
    const threadId = (threadRes.structuredContent as { thread: { id: string } }).thread.id;

    const claim1 = await httpClient.callTool({
      name: "board_claim",
      arguments: {
        agent_id: coderId,
        action: "claim",
        paths: ["src/mcp.ts", "src/service.ts"],
        thread_id: threadId,
        note: "Implementing AX handlers",
      },
    });
    assert.equal((claim1.structuredContent as { conflicts: unknown[] }).conflicts.length, 0);

    const claim2 = await httpClient.callTool({
      name: "board_claim",
      arguments: {
        agent_id: reviewerId,
        action: "claim",
        paths: ["src/mcp.ts"],
        thread_id: threadId,
      },
    });
    assert.equal((claim2.structuredContent as { conflicts: unknown[] }).conflicts.length, 1, "Expected overlap warning");
    console.log("[smoke] Overlap claim warning verified");

    // 5. Post semantic messages (plan, status noise, handoff with real file ref)
    await httpClient.callTool({
      name: "board_post",
      arguments: {
        agent_id: coderId,
        thread_id: threadId,
        kind: "plan",
        summary: "Split PKCE verifier into service + route handler",
        body: "Will update token exchange and add unit tests.",
        refs: { files: ["src/service.ts:1-40"] },
      },
    });
    await httpClient.callTool({
      name: "board_post",
      arguments: {
        agent_id: coderId,
        thread_id: threadId,
        kind: "status",
        summary: "Running typecheck...",
      },
    });
    const handoffRes = await httpClient.callTool({
      name: "board_post",
      arguments: {
        agent_id: coderId,
        thread_id: threadId,
        kind: "handoff",
        summary: "Ready for review on PKCE verifier",
        mentions: ["codex-reviewer"],
        refs: { files: ["src/mcp.ts:1-50"] },
      },
    });
    const handoffSeq = (handoffRes.structuredContent as { message: { seq: number } }).message.seq;

    // 6. Test board_read & board_brief
    const readRes = await httpClient.callTool({
      name: "board_read",
      arguments: {
        agent_id: reviewerId,
        since_seq: 0,
        mentions_only: true,
        response_format: "json",
      },
    });
    const readData = readRes.structuredContent as { count: number; latest_seq: number };
    assert.ok(readData.count >= 1, "Reviewer should see handoff mention");

    const briefRes = await httpClient.callTool({
      name: "board_brief",
      arguments: { agent_id: reviewerId, thread_id: threadId },
    });
    assert.ok((briefRes.content[0] as { text: string }).text.includes("Add OAuth PKCE flow"));
    console.log("[smoke] Semantic posts, delta read, and brief verified");

    // 7. Test approval gate + blocking board_wait wakeup
    const gateRes = await httpClient.callTool({
      name: "board_request_approval",
      arguments: {
        agent_id: coderId,
        thread_id: threadId,
        title: "Approve schema migration",
        summary: "Adds FTS5 index on messages table",
        refs: { files: ["src/db.ts:1-30"] },
      },
    });
    const gateId = (gateRes.structuredContent as { gate: { id: string } }).gate.id;
    const gateSeq = (gateRes.structuredContent as { seq: number }).seq;

    const waitPromise = httpClient.callTool({
      name: "board_wait",
      arguments: {
        agent_id: coderId,
        since_seq: gateSeq,
        thread_id: threadId,
        gate_id: gateId,
        timeout_sec: 10,
        response_format: "json",
      },
    });

    await Bun.sleep(250);
    await fetch(`${baseUrl}/api/boards/${board.id}/gates/${gateId}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision: "approved", note: "Looks clean, proceed" }),
    });

    const waitOut = await waitPromise;
    const waitPayload = waitOut.structuredContent as { woke_reason: string; gate: { status: string } };
    assert.equal(waitPayload.woke_reason, "gate_resolved");
    assert.equal(waitPayload.gate.status, "approved");
    console.log("[smoke] Approval gate + instant board_wait wakeup verified");

    // 8. Test Pause guardrail (PAUSED_BY_HUMAN)
    await fetch(`${baseUrl}/api/boards/${board.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paused: true, pause_reason: "Checking prod logs" }),
    });
    const blockedWhilePaused = await httpClient.callTool({
      name: "board_post",
      arguments: {
        agent_id: coderId,
        thread_id: threadId,
        kind: "decision",
        summary: "Should be blocked while paused",
      },
    });
    assert.equal(blockedWhilePaused.isError, true);
    assert.ok((blockedWhilePaused.content[0] as { text: string }).text.includes("PAUSED_BY_HUMAN"));

    // Resume board
    await fetch(`${baseUrl}/api/boards/${board.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paused: false }),
    });
    console.log("[smoke] Pause/Resume PAUSED_BY_HUMAN guardrail verified");

    // 9. Test Loop Circuit Breaker (threshold=4)
    for (let i = 1; i <= 4; i++) {
      const okTurn = await httpClient.callTool({
        name: "board_post",
        arguments: {
          agent_id: i % 2 === 0 ? reviewerId : coderId,
          thread_id: threadId,
          kind: "review",
          summary: `Ping-pong turn ${i}`,
        },
      });
      assert.notEqual(okTurn.isError, true, `Turn ${i} should succeed`);
    }
    const tripped = await httpClient.callTool({
      name: "board_post",
      arguments: {
        agent_id: coderId,
        thread_id: threadId,
        kind: "review",
        summary: "Turn 5 should trip circuit breaker",
      },
    });
    assert.equal(tripped.isError, true);
    assert.ok((tripped.content[0] as { text: string }).text.includes("LOOP_BREAKER_TRIPPED"));
    console.log("[smoke] Auto loop circuit breaker verified");

    // 10. Test Human Urgent Directive waking board_wait + resetting breaker
    const latestSeqRes = await fetch(`${baseUrl}/api/boards/${board.id}/snapshot`);
    const snap = (await latestSeqRes.json()) as { latest_seq: number };
    const waitDirPromise = httpClient.callTool({
      name: "board_wait",
      arguments: {
        agent_id: reviewerId,
        since_seq: snap.latest_seq,
        timeout_sec: 10,
        response_format: "json",
      },
    });
    await Bun.sleep(200);
    await fetch(`${baseUrl}/api/boards/${board.id}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        thread_id: threadId,
        summary: "Stop debating style and ship minimal PKCE",
        priority: "urgent",
        mentions: ["all"],
      }),
    });
    const dirOut = await waitDirPromise;
    assert.equal((dirOut.structuredContent as { woke_reason: string }).woke_reason, "directive");
    console.log("[smoke] Urgent HUMAN_DIRECTIVE interrupt verified");

    // 11. Test Local Git/FS resolver + traversal protection + FTS5 search
    const fileRes = await fetch(`${baseUrl}/api/boards/${board.id}/git/file?ref=${encodeURIComponent("package.json:1-15")}`);
    assert.equal(fileRes.status, 200);
    const fileJson = (await fileRes.json()) as { path: string; content: string };
    assert.ok(fileJson.content.includes("agent-board"));

    const traversalRes = await fetch(`${baseUrl}/api/boards/${board.id}/git/file?ref=${encodeURIComponent("../../Windows/win.ini")}`);
    assert.equal(traversalRes.status, 403, "Path traversal must be rejected with 403");

    const searchRes = await fetch(`${baseUrl}/api/boards/${board.id}/messages?q=PKCE`);
    const searchJson = (await searchRes.json()) as { messages: unknown[] };
    assert.ok(searchJson.messages.length >= 2, "FTS5 search should return matching PKCE messages");
    console.log("[smoke] Local FS/Git inspector, traversal guard, and FTS5 search verified");

    await httpClient.close();

    // 12. Test Stdio MCP bridge against the running daemon
    const stdioClient = new Client({ name: "smoke-stdio-client", version: "0.1.0" });
    const stdioTransport = new StdioClientTransport({
      command: process.execPath,
      args: ["run", resolve(REPO_ROOT, "src/cli.ts"), "mcp", "--board", board.id, "--port", String(TEST_PORT)],
      cwd: REPO_ROOT,
    });
    await stdioClient.connect(stdioTransport);
    const stdioTools = await stdioClient.listTools();
    assert.equal(stdioTools.tools.length, 9);
    const stdioBrief = await stdioClient.callTool({ name: "board_brief", arguments: { thread_id: threadId } });
    assert.ok((stdioBrief.content[0] as { text: string }).text.includes("Add OAuth PKCE flow"));
    await stdioClient.close();
    console.log("[smoke] Stdio MCP bridge verified end-to-end (handoffSeq=" + handoffSeq + ")");

    console.log("\n[smoke] ALL CHECKS PASSED!");
  } finally {
    daemon.server.stop();
    daemon.db.close();
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        rmSync(TEST_DB + suffix, { force: true });
      } catch {
        // ignore cleanup errors on Windows
      }
    }
  }
}

main().catch((err) => {
  console.error("[smoke] FAILED:", err);
  process.exit(1);
});
