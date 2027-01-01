import { existsSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { buildConnectSnippets } from "./connect.ts";
import { DEFAULT_HOST, DEFAULT_PORT, detectRepoRoot } from "./config.ts";
import { BoardDatabase } from "./db.ts";
import { BoardEventBus } from "./events.ts";
import { getGitDiff, getRepoGitInfo, readFileSnippet } from "./git.ts";
import { createBoardMcpServer, DirectBoardClient } from "./mcp.ts";
import { AgentBoardService } from "./service.ts";

const ALLOWED_LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

function isAllowedHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true;
  const hostname = hostHeader.replace(/:\d+$/, "").toLowerCase();
  return ALLOWED_LOCAL_HOSTS.has(hostname);
}

function isAllowedOriginHeader(originHeader: string | undefined): boolean {
  if (!originHeader) return true;
  try {
    const parsed = new URL(originHeader);
    return ALLOWED_LOCAL_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

export interface DaemonContext {
  app: Hono;
  db: BoardDatabase;
  events: BoardEventBus;
  service: AgentBoardService;
  port: number;
}

export function createDaemonApp(opts?: { dbPath?: string; port?: number; webDistDir?: string }): DaemonContext {
  const port = opts?.port ?? DEFAULT_PORT;
  const db = new BoardDatabase(opts?.dbPath);
  const events = new BoardEventBus();
  const service = new AgentBoardService(db, events);

  // Ensure current workspace repo exists as an initial board if none exist yet
  if (service.listBoards().length === 0) {
    service.ensureBoard({ repo_path: detectRepoRoot(process.cwd()) });
  }

  const app = new Hono();

  // Localhost DNS-rebinding & Origin guard
  app.use("*", async (c, next) => {
    if (!isAllowedHostHeader(c.req.header("host"))) {
      return c.json({ error: "Forbidden host header (localhost only)" }, 403);
    }
    const origin = c.req.header("origin");
    if (origin && !isAllowedOriginHeader(origin)) {
      return c.json({ error: "Forbidden origin header (localhost only)" }, 403);
    }
    if (origin) {
      c.header("Access-Control-Allow-Origin", origin);
      c.header("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
      c.header("Access-Control-Allow-Headers", "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version");
    }
    if (c.req.method === "OPTIONS") {
      return c.body(null, 204);
    }
    return next();
  });

  // ---- Health & Boards ----

  app.get("/api/health", (c) =>
    c.json({
      ok: true,
      version: "0.1.0",
      pid: process.pid,
      port,
      boards: service.listBoards().length,
    })
  );

  app.get("/api/boards", (c) => c.json({ boards: service.listBoards() }));

  app.post("/api/boards/ensure", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { board_id?: string; repo_path?: string; name?: string };
    const board = service.ensureBoard(body);
    return c.json({ board });
  });

  // ---- Board Snapshot, Brief, Controls, Connect ----

  app.get("/api/boards/:boardId/snapshot", (c) => {
    const boardId = c.req.param("boardId");
    const snapshot = service.getSnapshot(boardId);
    const messages = db.listMessages({ boardId, limit: 300 });
    return c.json({ ...snapshot, messages });
  });

  app.get("/api/boards/:boardId/brief", (c) => {
    const boardId = c.req.param("boardId");
    const agent_id = c.req.query("agent_id") || undefined;
    const thread_id = c.req.query("thread_id") || undefined;
    return c.json(service.getBrief(boardId, { agent_id, thread_id }));
  });

  app.get("/api/boards/:boardId/connect", (c) => {
    const board = service.getBoardOrThrow(c.req.param("boardId"));
    return c.json(buildConnectSnippets(board, port));
  });

  app.patch("/api/boards/:boardId", async (c) => {
    const boardId = c.req.param("boardId");
    const body = (await c.req.json()) as { paused?: boolean; pause_reason?: string | null; loop_threshold?: number };
    let board = service.getBoardOrThrow(boardId);
    if (body.paused !== undefined) {
      board = service.setBoardPaused(boardId, body.paused, body.pause_reason);
    }
    if (body.loop_threshold !== undefined) {
      board = service.updateBoardSettings(boardId, { loop_threshold: body.loop_threshold });
    }
    return c.json({ board });
  });

  // ---- Agents ----

  app.post("/api/boards/:boardId/agents/join", async (c) => {
    const boardId = c.req.param("boardId");
    const body = await c.req.json();
    const res = service.joinBoard(boardId, body);
    return c.json(res);
  });

  app.patch("/api/boards/:boardId/agents/:agentId", async (c) => {
    const boardId = c.req.param("boardId");
    const agentId = c.req.param("agentId");
    const body = (await c.req.json()) as { paused?: boolean };
    if (body.paused === undefined) {
      return c.json({ error: "Expected 'paused' boolean" }, 400);
    }
    const agent = service.setAgentPaused(boardId, agentId, body.paused);
    return c.json({ agent });
  });

  // ---- Threads ----

  app.post("/api/boards/:boardId/threads", async (c) => {
    const boardId = c.req.param("boardId");
    const body = await c.req.json();
    const thread = service.createThread(boardId, body);
    return c.json(thread);
  });

  app.patch("/api/boards/:boardId/threads/:threadId", async (c) => {
    const boardId = c.req.param("boardId");
    const threadId = c.req.param("threadId");
    const body = await c.req.json();
    const thread = service.updateThread(boardId, threadId, body);
    return c.json(thread);
  });

  // ---- Messages, Search, Updates & Long-Poll Wait ----

  app.get("/api/boards/:boardId/messages", (c) => {
    const boardId = c.req.param("boardId");
    const q = c.req.query("q");
    if (q && q.trim()) {
      const messages = db.searchMessages(boardId, q.trim(), Number(c.req.query("limit") ?? 50));
      return c.json({ messages, latest_seq: db.getLatestSeq(boardId) });
    }
    const sinceSeq = Number(c.req.query("since_seq") ?? 0);
    const threadId = c.req.query("thread_id") || undefined;
    const limit = Number(c.req.query("limit") ?? 200);
    const messages = db.listMessages({ boardId, sinceSeq, threadId, limit });
    return c.json({ messages, latest_seq: db.getLatestSeq(boardId) });
  });

  app.get("/api/boards/:boardId/updates", (c) => {
    const boardId = c.req.param("boardId");
    const res = service.readUpdates(boardId, {
      agent_id: c.req.query("agent_id") || undefined,
      since_seq: Number(c.req.query("since_seq") ?? 0),
      thread_id: c.req.query("thread_id") || undefined,
      mentions_only: c.req.query("mentions_only") === "1",
      message_id: c.req.query("message_id") || undefined,
      limit: Number(c.req.query("limit") ?? 50),
    });
    return c.json(res);
  });

  app.post("/api/boards/:boardId/messages", async (c) => {
    const boardId = c.req.param("boardId");
    const body = (await c.req.json()) as Record<string, unknown>;
    if (body.author_type === "agent" || typeof body.agent_id === "string") {
      const res = service.postAgentMessage(boardId, body as unknown as Parameters<AgentBoardService["postAgentMessage"]>[1]);
      return c.json(res, res.blocked ? 409 : 200);
    }
    const message = service.postHumanMessage(boardId, body as unknown as Parameters<AgentBoardService["postHumanMessage"]>[1]);
    return c.json({ message });
  });

  app.post("/api/boards/:boardId/wait", async (c) => {
    const boardId = c.req.param("boardId");
    const body = await c.req.json();
    const res = await service.waitForMessages(boardId, body, c.req.raw.signal);
    return c.json(res);
  });

  // ---- Claims & Approval Gates ----

  app.post("/api/boards/:boardId/claims", async (c) => {
    const boardId = c.req.param("boardId");
    const body = await c.req.json();
    const res = service.handleClaim(boardId, body);
    return c.json(res);
  });

  app.post("/api/boards/:boardId/gates", async (c) => {
    const boardId = c.req.param("boardId");
    const body = await c.req.json();
    const res = service.requestApproval(boardId, body);
    return c.json(res);
  });

  app.post("/api/boards/:boardId/gates/:gateId/resolve", async (c) => {
    const boardId = c.req.param("boardId");
    const gateId = c.req.param("gateId");
    const body = (await c.req.json()) as { decision: "approved" | "rejected"; note?: string };
    if (body.decision !== "approved" && body.decision !== "rejected") {
      return c.json({ error: "decision must be 'approved' or 'rejected'" }, 400);
    }
    const res = service.resolveApproval(boardId, gateId, body.decision, body.note);
    return c.json(res);
  });

  // ---- Read-only Local Git & FS Inspector ----

  app.get("/api/boards/:boardId/git/info", async (c) => {
    const board = service.getBoardOrThrow(c.req.param("boardId"));
    if (!board.repo_path) {
      return c.json({ is_git_repo: false, branch: null, dirty_count: 0, recent_commits: [] });
    }
    const info = await getRepoGitInfo(board.repo_path);
    return c.json(info);
  });

  app.get("/api/boards/:boardId/git/file", (c) => {
    const board = service.getBoardOrThrow(c.req.param("boardId"));
    if (!board.repo_path) {
      return c.json({ error: "This board has no local repository path attached." }, 400);
    }
    const ref = c.req.query("ref");
    if (!ref) return c.json({ error: "Missing 'ref' query param" }, 400);
    const snippet = readFileSnippet(board.repo_path, ref);
    return c.json(snippet);
  });

  app.get("/api/boards/:boardId/git/diff", async (c) => {
    const board = service.getBoardOrThrow(c.req.param("boardId"));
    if (!board.repo_path) {
      return c.json({ error: "This board has no local repository path attached." }, 400);
    }
    const diff = await getGitDiff(board.repo_path, {
      commit: c.req.query("commit") || undefined,
      base: c.req.query("base") || undefined,
      head: c.req.query("head") || undefined,
      branch: c.req.query("branch") || undefined,
      file: c.req.query("file") || undefined,
    });
    return c.json(diff);
  });

  // ---- Live SSE Stream for DX UI ----

  app.get("/api/boards/:boardId/events", (c) => {
    const boardId = c.req.param("boardId");
    service.getBoardOrThrow(boardId);

    return streamSSE(c, async (stream) => {
      await stream.writeSSE({
        event: "connected",
        data: JSON.stringify({ board_id: boardId, latest_seq: db.getLatestSeq(boardId) }),
      });

      const unsubscribe = events.subscribe((ev) => {
        if (ev.board_id !== boardId) return;
        void stream.writeSSE({ event: ev.type, data: JSON.stringify(ev) });
      });

      const heartbeat = setInterval(() => {
        void stream.writeSSE({ event: "ping", data: String(Date.now()) });
      }, 20_000);

      await new Promise<void>((resolveStream) => {
        stream.onAbort(() => {
          clearInterval(heartbeat);
          unsubscribe();
          resolveStream();
        });
      });
    });
  });

  // ---- Streamable HTTP MCP Endpoint (v2 Web Standard handler) ----

  const mcpHandler = createMcpHandler((ctx) => {
    const reqUrl = ctx.requestInfo ? new URL(ctx.requestInfo.url) : null;
    const boardParam = reqUrl?.searchParams.get("board") || undefined;
    const repoParam = reqUrl?.searchParams.get("repo") || undefined;
    const board = service.ensureBoard({ board_id: boardParam, repo_path: repoParam });
    return createBoardMcpServer(new DirectBoardClient(service, board.id), `${board.name} (${board.id})`);
  });

  app.all("/mcp", (c) => mcpHandler.fetch(c.req.raw));

  // ---- Error handler ----

  app.onError((err, c) => {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.includes("not found") ? 404 : message.includes("escapes repository") ? 403 : 400;
    return c.json({ error: message }, status);
  });

  // ---- Static DX Web UI (Next.js static export in web/out or dist/web) ----

  const defaultOutDir = resolve(import.meta.dir, "..", "web", "out");
  const fallbackDistDir = resolve(import.meta.dir, "..", "dist", "web");
  const webDistDir = opts?.webDistDir ?? (existsSync(defaultOutDir) ? defaultOutDir : fallbackDistDir);

  app.get("*", async (c) => {
    if (c.req.path.startsWith("/api/") || c.req.path === "/mcp") {
      return c.json({ error: "Not found" }, 404);
    }
    const reqPath = c.req.path === "/" ? "index.html" : c.req.path.replace(/^\/+/, "");
    const candidate = resolve(webDistDir, reqPath);
    if (candidate.startsWith(webDistDir) && existsSync(candidate)) {
      const file = Bun.file(candidate);
      const ext = extname(candidate).toLowerCase();
      return new Response(file, {
        headers: { "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream" },
      });
    }
    const indexHtml = join(webDistDir, "index.html");
    if (existsSync(indexHtml)) {
      return new Response(Bun.file(indexHtml), {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }
    return c.html(
      `<!doctype html><html><body style="background:#0c0e12;color:#e2e8f0;font-family:system-ui;padding:32px">
      <h2>Agent Board daemon is running</h2>
      <p>Web UI bundle not built yet. Run <code>bun run build:web</code> or open Vite dev server.</p>
      <p>MCP Streamable HTTP endpoint: <code>http://${DEFAULT_HOST}:${port}/mcp</code></p>
      </body></html>`,
      200
    );
  });

  return { app, db, events, service, port };
}

export function startDaemonServer(opts?: { host?: string; port?: number; dbPath?: string; webDistDir?: string }) {
  const host = opts?.host ?? DEFAULT_HOST;
  const port = opts?.port ?? DEFAULT_PORT;
  const ctx = createDaemonApp({ dbPath: opts?.dbPath, port, webDistDir: opts?.webDistDir });
  const server = Bun.serve({
    hostname: host,
    port,
    fetch: ctx.app.fetch,
    idleTimeout: 120,
  });
  return { server, ...ctx };
}
