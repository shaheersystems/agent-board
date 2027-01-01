import { Database } from "bun:sqlite";
import { DEFAULT_LOOP_THRESHOLD, getDbPath } from "./config.ts";
import type {
  Agent,
  AgentStatus,
  ApprovalGate,
  Board,
  GateStatus,
  Message,
  MessageKind,
  MessagePriority,
  MessageRefs,
  ScopeClaim,
  Thread,
  ThreadStatus,
  AuthorType,
} from "./types.ts";

interface BoardRow {
  id: string;
  name: string;
  repo_path: string | null;
  paused: number;
  pause_reason: string | null;
  loop_threshold: number;
  created_at: string;
  updated_at: string;
}

interface AgentRow {
  id: string;
  board_id: string;
  name: string;
  role: string;
  harness: string;
  model: string | null;
  branch: string | null;
  worktree_path: string | null;
  status: AgentStatus;
  paused: number;
  last_seen_at: string;
  created_at: string;
}

interface ThreadRow {
  id: string;
  board_id: string;
  title: string;
  goal: string;
  status: ThreadStatus;
  branch: string | null;
  owner_agent_id: string | null;
  summary: string | null;
  paused: number;
  breaker_tripped: number;
  breaker_reason: string | null;
  consecutive_agent_turns: number;
  last_message_seq: number;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  seq: number;
  id: string;
  board_id: string;
  thread_id: string | null;
  author_agent_id: string | null;
  author_name: string;
  author_role: string;
  author_type: AuthorType;
  kind: MessageKind;
  priority: MessagePriority;
  summary: string;
  body: string | null;
  mentions_json: string;
  refs_json: string | null;
  reply_to_id: string | null;
  gate_id: string | null;
  raw_ax_json: string | null;
  created_at: string;
}

interface ClaimRow {
  id: string;
  board_id: string;
  agent_id: string;
  agent_name?: string;
  thread_id: string | null;
  paths_json: string;
  branch: string | null;
  note: string | null;
  active: number;
  created_at: string;
  released_at: string | null;
}

interface GateRow {
  id: string;
  board_id: string;
  thread_id: string;
  requested_by_agent_id: string;
  requested_by_name?: string;
  title: string;
  summary: string;
  refs_json: string | null;
  status: GateStatus;
  resolution_note: string | null;
  resolved_by: string | null;
  created_at: string;
  resolved_at: string | null;
}

function parseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapBoard(row: BoardRow): Board {
  return {
    ...row,
    paused: Boolean(row.paused),
  };
}

function mapAgent(row: AgentRow): Agent {
  return {
    ...row,
    paused: Boolean(row.paused),
  };
}

function mapThread(row: ThreadRow): Thread {
  return {
    ...row,
    paused: Boolean(row.paused),
    breaker_tripped: Boolean(row.breaker_tripped),
  };
}

function mapMessage(row: MessageRow): Message {
  return {
    seq: row.seq,
    id: row.id,
    board_id: row.board_id,
    thread_id: row.thread_id,
    author_agent_id: row.author_agent_id,
    author_name: row.author_name,
    author_role: row.author_role,
    author_type: row.author_type,
    kind: row.kind,
    priority: row.priority,
    summary: row.summary,
    body: row.body,
    mentions: parseJson<string[]>(row.mentions_json, []),
    refs: parseJson<MessageRefs | null>(row.refs_json, null),
    reply_to_id: row.reply_to_id,
    gate_id: row.gate_id,
    raw_ax: parseJson<Record<string, unknown> | null>(row.raw_ax_json, null),
    created_at: row.created_at,
  };
}

function mapClaim(row: ClaimRow): ScopeClaim {
  return {
    id: row.id,
    board_id: row.board_id,
    agent_id: row.agent_id,
    agent_name: row.agent_name,
    thread_id: row.thread_id,
    paths: parseJson<string[]>(row.paths_json, []),
    branch: row.branch,
    note: row.note,
    active: Boolean(row.active),
    created_at: row.created_at,
    released_at: row.released_at,
  };
}

function mapGate(row: GateRow): ApprovalGate {
  return {
    id: row.id,
    board_id: row.board_id,
    thread_id: row.thread_id,
    requested_by_agent_id: row.requested_by_agent_id,
    requested_by_name: row.requested_by_name,
    title: row.title,
    summary: row.summary,
    refs: parseJson<MessageRefs | null>(row.refs_json, null),
    status: row.status,
    resolution_note: row.resolution_note,
    resolved_by: row.resolved_by,
    created_at: row.created_at,
    resolved_at: row.resolved_at,
  };
}

export class BoardDatabase {
  readonly db: Database;

  constructor(dbPath = getDbPath()) {
    this.db = new Database(dbPath, { create: true });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS boards (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        repo_path TEXT,
        paused INTEGER NOT NULL DEFAULT 0,
        pause_reason TEXT,
        loop_threshold INTEGER NOT NULL DEFAULT ${DEFAULT_LOOP_THRESHOLD},
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY,
        board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        harness TEXT NOT NULL,
        model TEXT,
        branch TEXT,
        worktree_path TEXT,
        status TEXT NOT NULL DEFAULT 'working',
        paused INTEGER NOT NULL DEFAULT 0,
        last_seen_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_board_name ON agents(board_id, lower(name));

      CREATE TABLE IF NOT EXISTS threads (
        id TEXT PRIMARY KEY,
        board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        goal TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open',
        branch TEXT,
        owner_agent_id TEXT,
        summary TEXT,
        paused INTEGER NOT NULL DEFAULT 0,
        breaker_tripped INTEGER NOT NULL DEFAULT 0,
        breaker_reason TEXT,
        consecutive_agent_turns INTEGER NOT NULL DEFAULT 0,
        last_message_seq INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_threads_board ON threads(board_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS messages (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
        thread_id TEXT REFERENCES threads(id) ON DELETE CASCADE,
        author_agent_id TEXT,
        author_name TEXT NOT NULL,
        author_role TEXT NOT NULL,
        author_type TEXT NOT NULL,
        kind TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT 'normal',
        summary TEXT NOT NULL,
        body TEXT,
        mentions_json TEXT NOT NULL DEFAULT '[]',
        refs_json TEXT,
        reply_to_id TEXT,
        gate_id TEXT,
        raw_ax_json TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_messages_board_seq ON messages(board_id, seq);
      CREATE INDEX IF NOT EXISTS idx_messages_thread_seq ON messages(board_id, thread_id, seq);

      CREATE TABLE IF NOT EXISTS claims (
        id TEXT PRIMARY KEY,
        board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
        agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        thread_id TEXT,
        paths_json TEXT NOT NULL DEFAULT '[]',
        branch TEXT,
        note TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        released_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_claims_board_active ON claims(board_id, active);

      CREATE TABLE IF NOT EXISTS approval_gates (
        id TEXT PRIMARY KEY,
        board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
        thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        requested_by_agent_id TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        refs_json TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        resolution_note TEXT,
        resolved_by TEXT,
        created_at TEXT NOT NULL,
        resolved_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_gates_board_status ON approval_gates(board_id, status);

      CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
        summary,
        body,
        author_name,
        kind,
        content='messages',
        content_rowid='seq'
      );

      CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
        INSERT INTO messages_fts(rowid, summary, body, author_name, kind)
        VALUES (new.seq, new.summary, coalesce(new.body, ''), new.author_name, new.kind);
      END;

      CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, summary, body, author_name, kind)
        VALUES('delete', old.seq, old.summary, coalesce(old.body, ''), old.author_name, old.kind);
      END;
    `);
  }

  close(): void {
    this.db.close();
  }

  // ---- Boards ----

  listBoards(): Board[] {
    const rows = this.db.query<BoardRow, []>(
      "SELECT * FROM boards ORDER BY updated_at DESC"
    ).all();
    return rows.map(mapBoard);
  }

  getBoard(id: string): Board | null {
    const row = this.db.query<BoardRow, [string]>(
      "SELECT * FROM boards WHERE id = ?"
    ).get(id);
    return row ? mapBoard(row) : null;
  }

  getBoardByRepoPath(repoPath: string): Board | null {
    const row = this.db.query<BoardRow, [string]>(
      "SELECT * FROM boards WHERE lower(repo_path) = lower(?)"
    ).get(repoPath);
    return row ? mapBoard(row) : null;
  }

  upsertBoard(input: { id: string; name: string; repo_path: string | null; loop_threshold?: number }): Board {
    const now = new Date().toISOString();
    const existing = this.getBoard(input.id);
    if (existing) {
      this.db.query(
        "UPDATE boards SET name = ?, repo_path = coalesce(?, repo_path), updated_at = ? WHERE id = ?"
      ).run(input.name, input.repo_path, now, input.id);
      return this.getBoard(input.id)!;
    }
    this.db.query(
      `INSERT INTO boards (id, name, repo_path, paused, pause_reason, loop_threshold, created_at, updated_at)
       VALUES (?, ?, ?, 0, NULL, ?, ?, ?)`
    ).run(input.id, input.name, input.repo_path, input.loop_threshold ?? DEFAULT_LOOP_THRESHOLD, now, now);
    return this.getBoard(input.id)!;
  }

  updateBoardControls(boardId: string, patch: { paused?: boolean; pause_reason?: string | null; loop_threshold?: number }): Board | null {
    const current = this.getBoard(boardId);
    if (!current) return null;
    const now = new Date().toISOString();
    const paused = patch.paused !== undefined ? (patch.paused ? 1 : 0) : (current.paused ? 1 : 0);
    const pauseReason = patch.pause_reason !== undefined ? patch.pause_reason : (patch.paused === false ? null : current.pause_reason);
    const loopThreshold = patch.loop_threshold ?? current.loop_threshold;
    this.db.query(
      "UPDATE boards SET paused = ?, pause_reason = ?, loop_threshold = ?, updated_at = ? WHERE id = ?"
    ).run(paused, pauseReason, loopThreshold, now, boardId);
    return this.getBoard(boardId);
  }

  // ---- Agents ----

  listAgents(boardId: string): Agent[] {
    const rows = this.db.query<AgentRow, [string]>(
      "SELECT * FROM agents WHERE board_id = ? ORDER BY last_seen_at DESC"
    ).all(boardId);
    return rows.map(mapAgent);
  }

  getAgent(id: string): Agent | null {
    const row = this.db.query<AgentRow, [string]>(
      "SELECT * FROM agents WHERE id = ?"
    ).get(id);
    return row ? mapAgent(row) : null;
  }

  getAgentByName(boardId: string, name: string): Agent | null {
    const row = this.db.query<AgentRow, [string, string]>(
      "SELECT * FROM agents WHERE board_id = ? AND lower(name) = lower(?)"
    ).get(boardId, name);
    return row ? mapAgent(row) : null;
  }

  upsertAgent(input: {
    id: string;
    board_id: string;
    name: string;
    role: string;
    harness: string;
    model?: string | null;
    branch?: string | null;
    worktree_path?: string | null;
    status?: AgentStatus;
  }): Agent {
    const now = new Date().toISOString();
    const existing = this.getAgentByName(input.board_id, input.name);
    if (existing) {
      this.db.query(
        `UPDATE agents
         SET role = ?, harness = ?, model = coalesce(?, model), branch = coalesce(?, branch),
             worktree_path = coalesce(?, worktree_path), status = ?, last_seen_at = ?
         WHERE id = ?`
      ).run(
        input.role,
        input.harness,
        input.model ?? null,
        input.branch ?? null,
        input.worktree_path ?? null,
        input.status ?? (existing.paused ? "paused" : "working"),
        now,
        existing.id
      );
      return this.getAgent(existing.id)!;
    }

    this.db.query(
      `INSERT INTO agents (id, board_id, name, role, harness, model, branch, worktree_path, status, paused, last_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      input.id,
      input.board_id,
      input.name,
      input.role,
      input.harness,
      input.model ?? null,
      input.branch ?? null,
      input.worktree_path ?? null,
      input.status ?? "working",
      now,
      now
    );
    return this.getAgent(input.id)!;
  }

  updateAgentState(agentId: string, patch: { status?: AgentStatus; paused?: boolean; branch?: string | null }): Agent | null {
    const existing = this.getAgent(agentId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const paused = patch.paused !== undefined ? (patch.paused ? 1 : 0) : (existing.paused ? 1 : 0);
    const status = patch.status ?? (patch.paused ? "paused" : existing.status);
    const branch = patch.branch !== undefined ? patch.branch : existing.branch;
    this.db.query(
      "UPDATE agents SET status = ?, paused = ?, branch = ?, last_seen_at = ? WHERE id = ?"
    ).run(status, paused, branch, now, agentId);
    return this.getAgent(agentId);
  }

  touchAgent(agentId: string, status?: AgentStatus): Agent | null {
    const existing = this.getAgent(agentId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const nextStatus = status ?? (existing.paused ? "paused" : existing.status === "offline" ? "working" : existing.status);
    this.db.query("UPDATE agents SET status = ?, last_seen_at = ? WHERE id = ?").run(nextStatus, now, agentId);
    return this.getAgent(agentId);
  }

  // ---- Threads ----

  listThreads(boardId: string): Thread[] {
    const rows = this.db.query<ThreadRow, [string]>(
      "SELECT * FROM threads WHERE board_id = ? ORDER BY updated_at DESC"
    ).all(boardId);
    return rows.map(mapThread);
  }

  getThread(id: string): Thread | null {
    const row = this.db.query<ThreadRow, [string]>(
      "SELECT * FROM threads WHERE id = ?"
    ).get(id);
    return row ? mapThread(row) : null;
  }

  createThread(input: {
    id: string;
    board_id: string;
    title: string;
    goal: string;
    status?: ThreadStatus;
    branch?: string | null;
    owner_agent_id?: string | null;
  }): Thread {
    const now = new Date().toISOString();
    this.db.query(
      `INSERT INTO threads (id, board_id, title, goal, status, branch, owner_agent_id, summary, paused, breaker_tripped, breaker_reason, consecutive_agent_turns, last_message_seq, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, 0, NULL, 0, 0, ?, ?)`
    ).run(
      input.id,
      input.board_id,
      input.title,
      input.goal,
      input.status ?? "open",
      input.branch ?? null,
      input.owner_agent_id ?? null,
      now,
      now
    );
    this.db.query("UPDATE boards SET updated_at = ? WHERE id = ?").run(now, input.board_id);
    return this.getThread(input.id)!;
  }

  updateThread(
    threadId: string,
    patch: {
      title?: string;
      status?: ThreadStatus;
      summary?: string | null;
      branch?: string | null;
      owner_agent_id?: string | null;
      paused?: boolean;
      breaker_tripped?: boolean;
      breaker_reason?: string | null;
      consecutive_agent_turns?: number;
      last_message_seq?: number;
    }
  ): Thread | null {
    const existing = this.getThread(threadId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db.query(
      `UPDATE threads
       SET title = ?, status = ?, summary = ?, branch = ?, owner_agent_id = ?,
           paused = ?, breaker_tripped = ?, breaker_reason = ?,
           consecutive_agent_turns = ?, last_message_seq = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      patch.title ?? existing.title,
      patch.status ?? existing.status,
      patch.summary !== undefined ? patch.summary : existing.summary,
      patch.branch !== undefined ? patch.branch : existing.branch,
      patch.owner_agent_id !== undefined ? patch.owner_agent_id : existing.owner_agent_id,
      patch.paused !== undefined ? (patch.paused ? 1 : 0) : (existing.paused ? 1 : 0),
      patch.breaker_tripped !== undefined ? (patch.breaker_tripped ? 1 : 0) : (existing.breaker_tripped ? 1 : 0),
      patch.breaker_reason !== undefined ? patch.breaker_reason : existing.breaker_reason,
      patch.consecutive_agent_turns ?? existing.consecutive_agent_turns,
      patch.last_message_seq ?? existing.last_message_seq,
      now,
      threadId
    );
    return this.getThread(threadId);
  }

  // ---- Messages ----

  getLatestSeq(boardId: string): number {
    const row = this.db.query<{ max_seq: number | null }, [string]>(
      "SELECT MAX(seq) as max_seq FROM messages WHERE board_id = ?"
    ).get(boardId);
    return row?.max_seq ?? 0;
  }

  insertMessage(input: {
    id: string;
    board_id: string;
    thread_id: string | null;
    author_agent_id: string | null;
    author_name: string;
    author_role: string;
    author_type: AuthorType;
    kind: MessageKind;
    priority: MessagePriority;
    summary: string;
    body?: string | null;
    mentions?: string[];
    refs?: MessageRefs | null;
    reply_to_id?: string | null;
    gate_id?: string | null;
    raw_ax?: Record<string, unknown> | null;
  }): Message {
    const now = new Date().toISOString();
    const res = this.db.query(
      `INSERT INTO messages (
        id, board_id, thread_id, author_agent_id, author_name, author_role, author_type,
        kind, priority, summary, body, mentions_json, refs_json, reply_to_id, gate_id, raw_ax_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      input.id,
      input.board_id,
      input.thread_id,
      input.author_agent_id,
      input.author_name,
      input.author_role,
      input.author_type,
      input.kind,
      input.priority,
      input.summary,
      input.body ?? null,
      JSON.stringify(input.mentions ?? []),
      input.refs ? JSON.stringify(input.refs) : null,
      input.reply_to_id ?? null,
      input.gate_id ?? null,
      input.raw_ax ? JSON.stringify(input.raw_ax) : null,
      now
    );

    const seq = Number(res.lastInsertRowid);
    if (input.thread_id) {
      this.db.query("UPDATE threads SET last_message_seq = ?, updated_at = ? WHERE id = ?").run(seq, now, input.thread_id);
    }
    this.db.query("UPDATE boards SET updated_at = ? WHERE id = ?").run(now, input.board_id);
    return this.getMessageBySeq(seq)!;
  }

  getMessageBySeq(seq: number): Message | null {
    const row = this.db.query<MessageRow, [number]>(
      "SELECT * FROM messages WHERE seq = ?"
    ).get(seq);
    return row ? mapMessage(row) : null;
  }

  getMessageById(boardId: string, id: string): Message | null {
    const row = this.db.query<MessageRow, [string, string]>(
      "SELECT * FROM messages WHERE board_id = ? AND id = ?"
    ).get(boardId, id);
    return row ? mapMessage(row) : null;
  }

  listMessages(opts: {
    boardId: string;
    sinceSeq?: number;
    threadId?: string;
    kinds?: MessageKind[];
    limit?: number;
    descending?: boolean;
  }): Message[] {
    const where: string[] = ["board_id = ?"];
    const params: (string | number)[] = [opts.boardId];

    if (opts.sinceSeq !== undefined && opts.sinceSeq > 0) {
      where.push("seq > ?");
      params.push(opts.sinceSeq);
    }
    if (opts.threadId) {
      where.push("thread_id = ?");
      params.push(opts.threadId);
    }
    if (opts.kinds && opts.kinds.length > 0) {
      where.push(`kind IN (${opts.kinds.map(() => "?").join(",")})`);
      params.push(...opts.kinds);
    }

    const order = opts.descending ? "DESC" : "ASC";
    const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
    params.push(limit);

    const rows = this.db
      .query<MessageRow, (string | number)[]>(
        `SELECT * FROM messages WHERE ${where.join(" AND ")} ORDER BY seq ${order} LIMIT ?`
      )
      .all(...params);
    return rows.map(mapMessage);
  }

  listUrgentDirectives(boardId: string, sinceSeq = 0, limit = 10): Message[] {
    const rows = this.db.query<MessageRow, [string, number, number]>(
      `SELECT * FROM messages
       WHERE board_id = ? AND seq > ? AND priority = 'urgent' AND author_type = 'human'
       ORDER BY seq DESC LIMIT ?`
    ).all(boardId, sinceSeq, limit);
    return rows.map(mapMessage).reverse();
  }

  searchMessages(boardId: string, query: string, limit = 40): Message[] {
    const trimmed = query.trim();
    if (!trimmed) return [];
    // Escape FTS special characters safely with double-quoted phrase fallback
    const safeQuery = `"${trimmed.replace(/"/g, '""')}"`;
    const rows = this.db.query<MessageRow, [string, string, number]>(
      `SELECT m.* FROM messages m
       JOIN messages_fts fts ON fts.rowid = m.seq
       WHERE m.board_id = ? AND messages_fts MATCH ?
       ORDER BY m.seq DESC LIMIT ?`
    ).all(boardId, safeQuery, limit);
    return rows.map(mapMessage);
  }

  // ---- Claims ----

  listClaims(boardId: string, activeOnly = true): ScopeClaim[] {
    const rows = this.db.query<ClaimRow, [string]>(
      `SELECT c.*, a.name AS agent_name
       FROM claims c
       LEFT JOIN agents a ON a.id = c.agent_id
       WHERE c.board_id = ? ${activeOnly ? "AND c.active = 1" : ""}
       ORDER BY c.created_at DESC`
    ).all(boardId);
    return rows.map(mapClaim);
  }

  createClaim(input: {
    id: string;
    board_id: string;
    agent_id: string;
    thread_id?: string | null;
    paths: string[];
    branch?: string | null;
    note?: string | null;
  }): ScopeClaim {
    const now = new Date().toISOString();
    this.db.query(
      `INSERT INTO claims (id, board_id, agent_id, thread_id, paths_json, branch, note, active, created_at, released_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, NULL)`
    ).run(
      input.id,
      input.board_id,
      input.agent_id,
      input.thread_id ?? null,
      JSON.stringify(input.paths),
      input.branch ?? null,
      input.note ?? null,
      now
    );
    const row = this.db.query<ClaimRow, [string]>(
      `SELECT c.*, a.name AS agent_name FROM claims c LEFT JOIN agents a ON a.id = c.agent_id WHERE c.id = ?`
    ).get(input.id)!;
    return mapClaim(row);
  }

  releaseClaims(boardId: string, agentId: string, paths?: string[]): ScopeClaim[] {
    const active = this.listClaims(boardId, true).filter((c) => c.agent_id === agentId);
    const now = new Date().toISOString();
    const released: ScopeClaim[] = [];
    for (const claim of active) {
      const shouldRelease = !paths || paths.length === 0 || claim.paths.some((p) => paths.includes(p));
      if (shouldRelease) {
        this.db.query("UPDATE claims SET active = 0, released_at = ? WHERE id = ?").run(now, claim.id);
        released.push({ ...claim, active: false, released_at: now });
      }
    }
    return released;
  }

  // ---- Approval Gates ----

  listGates(boardId: string, status?: GateStatus): ApprovalGate[] {
    const sql = status
      ? `SELECT g.*, a.name AS requested_by_name FROM approval_gates g
         LEFT JOIN agents a ON a.id = g.requested_by_agent_id
         WHERE g.board_id = ? AND g.status = ? ORDER BY g.created_at DESC`
      : `SELECT g.*, a.name AS requested_by_name FROM approval_gates g
         LEFT JOIN agents a ON a.id = g.requested_by_agent_id
         WHERE g.board_id = ? ORDER BY g.created_at DESC`;
    const rows = status
      ? this.db.query<GateRow, [string, string]>(sql).all(boardId, status)
      : this.db.query<GateRow, [string]>(sql).all(boardId);
    return rows.map(mapGate);
  }

  getGate(id: string): ApprovalGate | null {
    const row = this.db.query<GateRow, [string]>(
      `SELECT g.*, a.name AS requested_by_name FROM approval_gates g
       LEFT JOIN agents a ON a.id = g.requested_by_agent_id
       WHERE g.id = ?`
    ).get(id);
    return row ? mapGate(row) : null;
  }

  createGate(input: {
    id: string;
    board_id: string;
    thread_id: string;
    requested_by_agent_id: string;
    title: string;
    summary: string;
    refs?: MessageRefs | null;
  }): ApprovalGate {
    const now = new Date().toISOString();
    this.db.query(
      `INSERT INTO approval_gates (id, board_id, thread_id, requested_by_agent_id, title, summary, refs_json, status, resolution_note, resolved_by, created_at, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, ?, NULL)`
    ).run(
      input.id,
      input.board_id,
      input.thread_id,
      input.requested_by_agent_id,
      input.title,
      input.summary,
      input.refs ? JSON.stringify(input.refs) : null,
      now
    );
    return this.getGate(input.id)!;
  }

  resolveGate(gateId: string, status: "approved" | "rejected", note: string | null, resolvedBy = "human"): ApprovalGate | null {
    const existing = this.getGate(gateId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db.query(
      `UPDATE approval_gates SET status = ?, resolution_note = ?, resolved_by = ?, resolved_at = ? WHERE id = ?`
    ).run(status, note, resolvedBy, now, gateId);
    return this.getGate(gateId);
  }
}
