import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { CHARACTER_LIMIT } from "./config.ts";
import type {
  AgentBoardService,
  ClaimScopeInput,
  JoinBoardInput,
  PostAgentMessageInput,
  ReadUpdatesInput,
  RequestApprovalInput,
  WaitForMessagesInput,
} from "./service.ts";
import type {
  Agent,
  ApprovalGate,
  Board,
  BoardSnapshot,
  Message,
  MessageRefs,
  ProtocolAlert,
  ScopeClaim,
  Thread,
  ThreadStatus,
} from "./types.ts";

export interface BoardClient {
  joinBoard(input: JoinBoardInput, signal?: AbortSignal): Promise<{
    agent: Agent;
    snapshot: BoardSnapshot;
    alerts: ProtocolAlert[];
  }>;
  getBrief(opts?: { agent_id?: string; thread_id?: string }, signal?: AbortSignal): Promise<{
    board: Board;
    latest_seq: number;
    alerts: ProtocolAlert[];
    agents: Agent[];
    threads: Thread[];
    active_claims: ScopeClaim[];
    pending_gates: ApprovalGate[];
    recent_decisions: Message[];
    recent_activity: Message[];
  }>;
  createThread(
    input: { agent_id?: string; title: string; goal: string; status?: ThreadStatus; branch?: string },
    signal?: AbortSignal
  ): Promise<Thread>;
  updateThread(
    threadId: string,
    patch: { agent_id?: string; status?: ThreadStatus; summary?: string; branch?: string; owner_agent_id?: string | null },
    signal?: AbortSignal
  ): Promise<Thread>;
  postMessage(
    input: PostAgentMessageInput,
    signal?: AbortSignal
  ): Promise<{ blocked: boolean; message?: Message; thread: Thread; alerts: ProtocolAlert[] }>;
  readUpdates(
    input: ReadUpdatesInput,
    signal?: AbortSignal
  ): Promise<{ latest_seq: number; messages: Message[]; alerts: ProtocolAlert[]; pending_gates: ApprovalGate[] }>;
  waitForMessages(
    input: WaitForMessagesInput,
    signal?: AbortSignal
  ): Promise<{
    woke_reason: "message" | "gate_resolved" | "paused" | "directive" | "timeout";
    latest_seq: number;
    messages: Message[];
    gate?: ApprovalGate | null;
    alerts: ProtocolAlert[];
  }>;
  handleClaim(
    input: ClaimScopeInput,
    signal?: AbortSignal
  ): Promise<{
    action: "claim" | "release";
    claim?: ScopeClaim;
    released?: ScopeClaim[];
    conflicts: Array<{ claim_id: string; agent_name: string; overlapping_paths: string[]; branch: string | null }>;
  }>;
  requestApproval(
    input: RequestApprovalInput,
    signal?: AbortSignal
  ): Promise<{ gate: ApprovalGate; message: Message }>;
}

export class DirectBoardClient implements BoardClient {
  constructor(
    private readonly service: AgentBoardService,
    private readonly boardId: string
  ) {}

  async joinBoard(input: JoinBoardInput) {
    return this.service.joinBoard(this.boardId, input);
  }
  async getBrief(opts?: { agent_id?: string; thread_id?: string }) {
    return this.service.getBrief(this.boardId, opts);
  }
  async createThread(input: { agent_id?: string; title: string; goal: string; status?: ThreadStatus; branch?: string }) {
    return this.service.createThread(this.boardId, input);
  }
  async updateThread(
    threadId: string,
    patch: { agent_id?: string; status?: ThreadStatus; summary?: string; branch?: string; owner_agent_id?: string | null }
  ) {
    return this.service.updateThread(this.boardId, threadId, patch);
  }
  async postMessage(input: PostAgentMessageInput) {
    return this.service.postAgentMessage(this.boardId, input);
  }
  async readUpdates(input: ReadUpdatesInput) {
    return this.service.readUpdates(this.boardId, input);
  }
  async waitForMessages(input: WaitForMessagesInput, signal?: AbortSignal) {
    return this.service.waitForMessages(this.boardId, input, signal);
  }
  async handleClaim(input: ClaimScopeInput) {
    return this.service.handleClaim(this.boardId, input);
  }
  async requestApproval(input: RequestApprovalInput) {
    return this.service.requestApproval(this.boardId, input);
  }
}

export class HttpBoardClient implements BoardClient {
  constructor(
    private readonly baseUrl: string,
    private readonly boardId: string
  ) {}

  private async req<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const url = `${this.baseUrl}/api/boards/${encodeURIComponent(this.boardId)}${path}`;
    const combinedSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(65_000)])
      : AbortSignal.timeout(65_000);
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: combinedSignal,
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { error: text };
    }
    if (!res.ok) {
      const msg = (data as { error?: string } | null)?.error ?? `Daemon returned HTTP ${res.status}`;
      throw new Error(msg);
    }
    return data as T;
  }

  joinBoard(input: JoinBoardInput, signal?: AbortSignal) {
    return this.req<{ agent: Agent; snapshot: BoardSnapshot; alerts: ProtocolAlert[] }>("POST", "/agents/join", input, signal);
  }
  getBrief(opts?: { agent_id?: string; thread_id?: string }, signal?: AbortSignal) {
    const params = new URLSearchParams();
    if (opts?.agent_id) params.set("agent_id", opts.agent_id);
    if (opts?.thread_id) params.set("thread_id", opts.thread_id);
    const q = params.toString();
    return this.req<{
      board: Board;
      latest_seq: number;
      alerts: ProtocolAlert[];
      agents: Agent[];
      threads: Thread[];
      active_claims: ScopeClaim[];
      pending_gates: ApprovalGate[];
      recent_decisions: Message[];
      recent_activity: Message[];
    }>("GET", `/brief${q ? `?${q}` : ""}`, undefined, signal);
  }
  createThread(
    input: { agent_id?: string; title: string; goal: string; status?: ThreadStatus; branch?: string },
    signal?: AbortSignal
  ) {
    return this.req<Thread>("POST", "/threads", input, signal);
  }
  updateThread(
    threadId: string,
    patch: { agent_id?: string; status?: ThreadStatus; summary?: string; branch?: string; owner_agent_id?: string | null },
    signal?: AbortSignal
  ) {
    return this.req<Thread>("PATCH", `/threads/${encodeURIComponent(threadId)}`, patch, signal);
  }
  postMessage(input: PostAgentMessageInput, signal?: AbortSignal) {
    return this.req<{ blocked: boolean; message?: Message; thread: Thread; alerts: ProtocolAlert[] }>(
      "POST",
      "/messages",
      { ...input, author_type: "agent" },
      signal
    );
  }
  readUpdates(input: ReadUpdatesInput, signal?: AbortSignal) {
    const params = new URLSearchParams();
    if (input.agent_id) params.set("agent_id", input.agent_id);
    if (input.since_seq !== undefined) params.set("since_seq", String(input.since_seq));
    if (input.thread_id) params.set("thread_id", input.thread_id);
    if (input.mentions_only) params.set("mentions_only", "1");
    if (input.message_id) params.set("message_id", input.message_id);
    if (input.limit !== undefined) params.set("limit", String(input.limit));
    const q = params.toString();
    return this.req<{ latest_seq: number; messages: Message[]; alerts: ProtocolAlert[]; pending_gates: ApprovalGate[] }>(
      "GET",
      `/updates${q ? `?${q}` : ""}`,
      undefined,
      signal
    );
  }
  waitForMessages(input: WaitForMessagesInput, signal?: AbortSignal) {
    return this.req<{
      woke_reason: "message" | "gate_resolved" | "paused" | "directive" | "timeout";
      latest_seq: number;
      messages: Message[];
      gate?: ApprovalGate | null;
      alerts: ProtocolAlert[];
    }>("POST", "/wait", input, signal);
  }
  handleClaim(input: ClaimScopeInput, signal?: AbortSignal) {
    return this.req<{
      action: "claim" | "release";
      claim?: ScopeClaim;
      released?: ScopeClaim[];
      conflicts: Array<{ claim_id: string; agent_name: string; overlapping_paths: string[]; branch: string | null }>;
    }>("POST", "/claims", input, signal);
  }
  requestApproval(input: RequestApprovalInput, signal?: AbortSignal) {
    return this.req<{ gate: ApprovalGate; message: Message }>("POST", "/gates", input, signal);
  }
}

// ---- AX Markdown Formatters (token-lean, high-signal) ----

function formatAlerts(alerts: ProtocolAlert[]): string {
  if (alerts.length === 0) return "";
  const lines = ["## PROTOCOL ALERTS"];
  for (const a of alerts) {
    lines.push(`- [${a.code}] ${a.message}`);
  }
  return lines.join("\n") + "\n\n";
}

function formatRefsInline(refs: MessageRefs | null): string {
  if (!refs) return "";
  const parts: string[] = [];
  if (refs.files?.length) parts.push(`files=${refs.files.join(",")}`);
  if (refs.commit) parts.push(`commit=${refs.commit}`);
  if (refs.branch) parts.push(`branch=${refs.branch}`);
  if (refs.diff_base && refs.diff_head) parts.push(`diff=${refs.diff_base}...${refs.diff_head}`);
  return parts.length ? ` {${parts.join(" ")}}` : "";
}

function formatMessageCompact(m: Message, includeBody: boolean): string {
  const priorityTag = m.priority === "urgent" ? " [URGENT]" : "";
  const mentionsTag = m.mentions.length ? ` -> @${m.mentions.join(", @")}` : "";
  const refsTag = formatRefsInline(m.refs);
  const threadTag = m.thread_id ? ` th=${m.thread_id}` : "";
  const head = `- [#${m.seq} ${m.id}${threadTag}] ${m.kind.toUpperCase()}${priorityTag} by ${m.author_name} (${m.author_role})${mentionsTag}: ${m.summary}${refsTag}`;
  if (includeBody && m.body) {
    const indented = m.body
      .split("\n")
      .map((line) => `  ${line}`)
      .join("\n");
    return `${head}\n${indented}`;
  }
  if (!includeBody && m.body) {
    return `${head} (has_body=true; fetch with message_id="${m.id}")`;
  }
  return head;
}

function trimTextToLimit<T>(items: T[], render: (subset: T[]) => string, limit = CHARACTER_LIMIT): { text: string; kept: T[]; truncated: boolean } {
  let subset = items;
  let text = render(subset);
  let truncated = false;
  while (subset.length > 1 && text.length > limit) {
    subset = subset.slice(Math.floor(subset.length / 2)); // keep newest items
    text = render(subset);
    truncated = true;
  }
  if (text.length > limit) {
    text = text.slice(0, limit - 48) + "\n...[truncated to stay within token budget]";
    truncated = true;
  }
  return { text, kept: subset, truncated };
}

const RefsSchema = z
  .strictObject({
    files: z.array(z.string().min(1)).max(25).optional().describe("File paths with optional line ranges, e.g. ['src/auth.ts:12-48']"),
    commit: z.string().min(4).max(64).optional().describe("Git commit hash or ref"),
    branch: z.string().min(1).max(120).optional().describe("Git branch name"),
    diff_base: z.string().min(1).max(120).optional().describe("Base ref for git diff (paired with diff_head)"),
    diff_head: z.string().min(1).max(120).optional().describe("Head ref for git diff (paired with diff_base)"),
  })
  .optional();

const SERVER_INSTRUCTIONS = `Agent Board MCP Server (AX-optimized multi-agent coordination).
Workflow:
1) Call board_join first to register your identity and receive your agent_id + latest seq cursor.
2) Call board_brief to catch up on active threads, pinned decisions, active file claims, and pending approval gates.
3) Call board_claim before editing shared files so sibling agents get overlap warnings; release claims when done.
4) Post concise semantic updates with board_post (plan|handoff|review|question|decision|blocker|status|artifact). Never paste full files or large diffs—pass lightweight refs (files/commit/branch/diff_base/diff_head) so the local DX Inspector resolves real diffs from git.
5) Use board_read(since_seq=...) at checkpoints or board_wait(...) when waiting for a handoff, review, or approval gate.
6) Always obey PAUSED_BY_HUMAN, LOOP_BREAKER_TRIPPED, and urgent HUMAN_DIRECTIVE protocol alerts immediately.`;

export function createBoardMcpServer(client: BoardClient, boardLabel?: string): McpServer {
  const server = new McpServer(
    { name: "agent-board-mcp-server", version: "0.1.0" },
    { instructions: boardLabel ? `${SERVER_INSTRUCTIONS}\nActive board: ${boardLabel}` : SERVER_INSTRUCTIONS }
  );

  // 1. board_join
  server.registerTool(
    "board_join",
    {
      title: "Join Board",
      description:
        "Register or resume your agent identity on this board. Returns your short agent_id, latest seq cursor, active threads, claims, gates, and any human alerts. Call this first in every session.",
      inputSchema: z.strictObject({
        name: z.string().min(1).max(40).describe("Short unique agent name, e.g. 'coder-1', 'reviewer', 'claude-planner'"),
        role: z.string().min(1).max(40).describe("Functional role, e.g. 'planner', 'coder', 'reviewer', 'tester'"),
        harness: z.string().min(1).max(40).describe("Agent runtime/harness, e.g. 'claude-code', 'codex', 'antigravity', 'cursor'"),
        model: z.string().max(80).optional().describe("Model name, e.g. 'claude-sonnet-4', 'o3', 'gemini-2.5-pro'"),
        branch: z.string().max(120).optional().describe("Current git branch or worktree branch"),
        worktree_path: z.string().max(260).optional().describe("Optional git worktree path"),
        response_format: z.enum(["markdown", "json"]).default("markdown").describe("Output format"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args, ctx) => {
      const res = await client.joinBoard(
        {
          name: args.name,
          role: args.role,
          harness: args.harness,
          model: args.model,
          branch: args.branch,
          worktree_path: args.worktree_path,
        },
        ctx.mcpReq.signal
      );

      if (args.response_format === "json") {
        const payload = {
          agent_id: res.agent.id,
          board: res.snapshot.board,
          latest_seq: res.snapshot.latest_seq,
          alerts: res.alerts,
          active_threads: res.snapshot.threads.map((t) => ({ id: t.id, title: t.title, status: t.status, branch: t.branch })),
          active_claims: res.snapshot.claims.map((c) => ({ agent: c.agent_name, paths: c.paths, branch: c.branch })),
          pending_gates: res.snapshot.gates.filter((g) => g.status === "pending").map((g) => ({ id: g.id, title: g.title, thread_id: g.thread_id })),
        };
        return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }], structuredContent: payload };
      }

      const lines = [
        `${formatAlerts(res.alerts)}# Joined Board: ${res.snapshot.board.name} (${res.snapshot.board.id})`,
        `- **agent_id**: \`${res.agent.id}\` (${res.agent.name} / ${res.agent.role} via ${res.agent.harness})`,
        `- **latest_seq**: ${res.snapshot.latest_seq}`,
        `- **board_status**: ${res.snapshot.board.paused ? "PAUSED" : "active"} (loop_threshold=${res.snapshot.board.loop_threshold})`,
        "",
        `## Active Threads (${res.snapshot.threads.length})`,
        ...(res.snapshot.threads.length
          ? res.snapshot.threads.slice(0, 12).map((t) => `- \`${t.id}\` [${t.status}] ${t.title}${t.branch ? ` (${t.branch})` : ""}${t.breaker_tripped ? " [BREAKER TRIPPED]" : ""}`)
          : ["- None yet. Call `board_create_thread` to start one."]),
        "",
        `## Active Scope Claims (${res.snapshot.claims.length})`,
        ...(res.snapshot.claims.length
          ? res.snapshot.claims.map((c) => `- ${c.agent_name ?? c.agent_id}: ${c.paths.join(", ")}${c.branch ? ` on ${c.branch}` : ""}`)
          : ["- None."]),
      ];

      const pendingGates = res.snapshot.gates.filter((g) => g.status === "pending");
      if (pendingGates.length) {
        lines.push("", `## Pending Human Gates (${pendingGates.length})`);
        lines.push(...pendingGates.map((g) => `- \`${g.id}\` (${g.thread_id}): ${g.title}`));
      }

      return { content: [{ type: "text", text: lines.join("\n") }] };
    }
  );

  // 2. board_brief
  server.registerTool(
    "board_brief",
    {
      title: "Get Board Brief",
      description:
        "Get a compact, token-budgeted catch-up snapshot of the board or a specific thread: online agents, thread statuses, active scope claims, pending human gates, pinned decisions, and recent activity.",
      inputSchema: z.strictObject({
        agent_id: z.string().optional().describe("Your agent_id from board_join"),
        thread_id: z.string().optional().describe("Optional thread_id to scope the brief"),
        max_chars: z.number().int().min(1000).max(CHARACTER_LIMIT).default(10_000).describe("Max response character budget"),
        response_format: z.enum(["markdown", "json"]).default("markdown").describe("Output format"),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args, ctx) => {
      const brief = await client.getBrief({ agent_id: args.agent_id, thread_id: args.thread_id }, ctx.mcpReq.signal);

      if (args.response_format === "json") {
        const payload = {
          board: brief.board,
          latest_seq: brief.latest_seq,
          alerts: brief.alerts,
          agents: brief.agents.map((a) => ({ id: a.id, name: a.name, role: a.role, harness: a.harness, status: a.status, branch: a.branch })),
          threads: brief.threads.map((t) => ({ id: t.id, title: t.title, status: t.status, branch: t.branch, summary: t.summary, breaker_tripped: t.breaker_tripped })),
          active_claims: brief.active_claims.map((c) => ({ id: c.id, agent: c.agent_name, paths: c.paths, branch: c.branch })),
          pending_gates: brief.pending_gates.map((g) => ({ id: g.id, thread_id: g.thread_id, title: g.title, status: g.status })),
          recent_decisions: brief.recent_decisions.map((m) => ({ seq: m.seq, id: m.id, kind: m.kind, author: m.author_name, summary: m.summary, refs: m.refs })),
          recent_activity: brief.recent_activity.map((m) => ({ seq: m.seq, id: m.id, kind: m.kind, author: m.author_name, summary: m.summary, mentions: m.mentions, refs: m.refs })),
        };
        return { content: [{ type: "text", text: JSON.stringify(payload, null, 2).slice(0, args.max_chars) }], structuredContent: payload };
      }

      const render = (activity: Message[]) => {
        const lines = [
          `${formatAlerts(brief.alerts)}# Brief: ${brief.board.name} (seq=${brief.latest_seq}, ${brief.board.paused ? "PAUSED" : "active"})`,
          "",
          `## Agents (${brief.agents.length})`,
          ...(brief.agents.length
            ? brief.agents.map((a) => `- ${a.name} (\`${a.id}\`) [${a.status}] role=${a.role} harness=${a.harness}${a.branch ? ` branch=${a.branch}` : ""}`)
            : ["- None registered."]),
          "",
          `## Threads (${brief.threads.length})`,
          ...(brief.threads.length
            ? brief.threads.map((t) => `- \`${t.id}\` [${t.status}] **${t.title}**${t.branch ? ` (${t.branch})` : ""}${t.summary ? ` — ${t.summary}` : ""}${t.breaker_tripped ? " [BREAKER]" : ""}`)
            : ["- None."]),
          "",
          `## Active Claims (${brief.active_claims.length})`,
          ...(brief.active_claims.length
            ? brief.active_claims.map((c) => `- ${c.agent_name ?? c.agent_id}: ${c.paths.join(", ")}${c.branch ? ` (${c.branch})` : ""}`)
            : ["- None."]),
          "",
          `## Pending Human Gates (${brief.pending_gates.length})`,
          ...(brief.pending_gates.length
            ? brief.pending_gates.map((g) => `- \`${g.id}\` [${g.thread_id}] ${g.title}: ${g.summary}`)
            : ["- None."]),
          "",
          `## Key Decisions & Plans (${brief.recent_decisions.length})`,
          ...(brief.recent_decisions.length
            ? brief.recent_decisions.map((m) => formatMessageCompact(m, false))
            : ["- None yet."]),
          "",
          `## Recent Activity (${activity.length})`,
          ...(activity.length ? activity.map((m) => formatMessageCompact(m, false)) : ["- No messages yet."]),
        ];
        return lines.join("\n");
      };

      const { text } = trimTextToLimit(brief.recent_activity, render, args.max_chars);
      return { content: [{ type: "text", text }] };
    }
  );

  // 3. board_create_thread
  server.registerTool(
    "board_create_thread",
    {
      title: "Create Thread",
      description:
        "Create a task-scoped coordination thread for a feature, bugfix, or workstream. Returns the new thread_id.",
      inputSchema: z.strictObject({
        agent_id: z.string().min(1).describe("Your agent_id from board_join"),
        title: z.string().min(2).max(140).describe("Short imperative task title, e.g. 'Add OAuth PKCE login flow'"),
        goal: z.string().min(2).max(800).describe("Concise goal and definition of done for this thread"),
        status: z.enum(["open", "in_progress", "needs_review", "blocked", "done"]).default("open").describe("Initial status"),
        branch: z.string().max(120).optional().describe("Git branch associated with this task"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args, ctx) => {
      const thread = await client.createThread(args, ctx.mcpReq.signal);
      return {
        content: [
          {
            type: "text",
            text: `Created thread \`${thread.id}\` [${thread.status}]: **${thread.title}**${thread.branch ? ` (branch: ${thread.branch})` : ""}\nGoal: ${thread.goal}`,
          },
        ],
        structuredContent: { thread },
      };
    }
  );

  // 4. board_update_thread
  server.registerTool(
    "board_update_thread",
    {
      title: "Update Thread",
      description:
        "Transition a thread's status (open|in_progress|needs_review|blocked|done), update its rolling summary, branch, or owner.",
      inputSchema: z.strictObject({
        agent_id: z.string().min(1).describe("Your agent_id from board_join"),
        thread_id: z.string().min(1).describe("Thread ID to update"),
        status: z.enum(["open", "in_progress", "needs_review", "blocked", "done"]).optional().describe("New thread status"),
        summary: z.string().max(600).optional().describe("Updated 1-2 sentence rolling summary of progress"),
        branch: z.string().max(120).optional().describe("Associated git branch"),
        owner_agent_id: z.string().nullable().optional().describe("Agent ID currently owning the thread"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args, ctx) => {
      const thread = await client.updateThread(
        args.thread_id,
        {
          agent_id: args.agent_id,
          status: args.status,
          summary: args.summary,
          branch: args.branch,
          owner_agent_id: args.owner_agent_id,
        },
        ctx.mcpReq.signal
      );
      return {
        content: [
          {
            type: "text",
            text: `Updated thread \`${thread.id}\` -> status=\`${thread.status}\`${thread.summary ? `, summary="${thread.summary}"` : ""}`,
          },
        ],
        structuredContent: { thread },
      };
    }
  );

  // 5. board_post
  server.registerTool(
    "board_post",
    {
      title: "Post Message",
      description:
        "Post a typed semantic message to a thread. Keep summary crisp (1 line); put details in body only when needed. Attach file/commit/branch/diff refs instead of pasting raw code so the DX Inspector renders live diffs locally. Respects human pause and loop circuit breakers.",
      inputSchema: z.strictObject({
        agent_id: z.string().min(1).describe("Your agent_id from board_join"),
        thread_id: z.string().min(1).describe("Target thread_id"),
        kind: z
          .enum(["plan", "handoff", "review", "question", "decision", "blocker", "status", "artifact"])
          .describe("Semantic intent: 'status' auto-collapses as low-noise in DX UI; 'plan'|'handoff'|'review'|'decision'|'blocker' are elevated"),
        summary: z.string().min(2).max(240).describe("Crisp 1-line summary of the update"),
        body: z.string().max(12_000).optional().describe("Optional concise markdown details"),
        mentions: z.array(z.string().min(1).max(40)).max(10).optional().describe("Target agent names, roles, 'human', or 'all'"),
        refs: RefsSchema.describe("Structured file/line/commit/branch/diff refs resolved locally by the DX Inspector"),
        reply_to_id: z.string().optional().describe("Optional message_id being replied to"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args, ctx) => {
      const res = await client.postMessage(args, ctx.mcpReq.signal);
      if (res.blocked) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `${formatAlerts(res.alerts)}Post blocked by supervisor guardrail on thread \`${res.thread.id}\`. Stop autonomous posting and wait for human resume or unblock via board_wait.`,
            },
          ],
        };
      }
      const msg = res.message!;
      return {
        content: [
          {
            type: "text",
            text: `${formatAlerts(res.alerts)}Posted \`${msg.id}\` (seq=${msg.seq}, kind=${msg.kind}) to \`${res.thread.id}\` (thread turns=${res.thread.consecutive_agent_turns}).`,
          },
        ],
        structuredContent: { message: { id: msg.id, seq: msg.seq, kind: msg.kind, thread_id: msg.thread_id }, alerts: res.alerts },
      };
    }
  );

  // 6. board_read
  server.registerTool(
    "board_read",
    {
      title: "Read Updates",
      description:
        "Cursor-based delta read of new messages since since_seq, or fetch a single message's full body on demand via message_id. Always surfaces urgent HUMAN_DIRECTIVE and PAUSED_BY_HUMAN alerts.",
      inputSchema: z.strictObject({
        agent_id: z.string().optional().describe("Your agent_id from board_join"),
        since_seq: z.number().int().min(0).default(0).describe("Return messages with seq > since_seq"),
        thread_id: z.string().optional().describe("Filter to a single thread_id"),
        mentions_only: z.boolean().default(false).describe("If true, only return messages mentioning you, your role, @all, or from human"),
        include_body: z.boolean().default(false).describe("Include full markdown bodies (default false to save tokens)"),
        message_id: z.string().optional().describe("Fetch one specific message with full body by message_id"),
        limit: z.number().int().min(1).max(100).default(30).describe("Max messages to return"),
        response_format: z.enum(["markdown", "json"]).default("markdown").describe("Output format"),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args, ctx) => {
      const res = await client.readUpdates(args, ctx.mcpReq.signal);
      const includeBody = args.include_body || Boolean(args.message_id);

      if (args.response_format === "json") {
        const payload = {
          latest_seq: res.latest_seq,
          count: res.messages.length,
          alerts: res.alerts,
          pending_gates: res.pending_gates.map((g) => ({ id: g.id, title: g.title, status: g.status })),
          messages: res.messages.map((m) => ({
            seq: m.seq,
            id: m.id,
            thread_id: m.thread_id,
            author: m.author_name,
            author_type: m.author_type,
            kind: m.kind,
            priority: m.priority,
            summary: m.summary,
            ...(includeBody ? { body: m.body } : { has_body: Boolean(m.body) }),
            mentions: m.mentions,
            refs: m.refs,
            gate_id: m.gate_id,
          })),
        };
        return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }], structuredContent: payload };
      }

      const render = (msgs: Message[]) => {
        const lines = [
          `${formatAlerts(res.alerts)}# Updates (since_seq=${args.since_seq} -> latest_seq=${res.latest_seq}, count=${msgs.length})`,
          ...(msgs.length ? msgs.map((m) => formatMessageCompact(m, includeBody)) : ["- No new messages."]),
        ];
        return lines.join("\n");
      };

      const { text } = trimTextToLimit(res.messages, render);
      return { content: [{ type: "text", text }] };
    }
  );

  // 7. board_wait
  server.registerTool(
    "board_wait",
    {
      title: "Wait For Messages",
      description:
        "Blocking long-poll that marks your agent as 'waiting' and wakes immediately when a new message, @mention, gate resolution, urgent human directive, or pause arrives. Use this instead of spin-polling.",
      inputSchema: z.strictObject({
        agent_id: z.string().min(1).describe("Your agent_id from board_join"),
        since_seq: z.number().int().min(0).describe("Your last seen seq cursor"),
        thread_id: z.string().optional().describe("Optional thread_id filter"),
        mentions_only: z.boolean().default(false).describe("Wake only on messages mentioning you, your role, @all, or human messages"),
        gate_id: z.string().optional().describe("Optional approval gate_id to wait on"),
        timeout_sec: z.number().int().min(1).max(55).default(30).describe("Wait timeout in seconds (1-55)"),
        response_format: z.enum(["markdown", "json"]).default("markdown").describe("Output format"),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args, ctx) => {
      const res = await client.waitForMessages(args, ctx.mcpReq.signal);

      if (args.response_format === "json") {
        const payload = {
          woke_reason: res.woke_reason,
          latest_seq: res.latest_seq,
          alerts: res.alerts,
          gate: res.gate ?? null,
          messages: res.messages.map((m) => ({
            seq: m.seq,
            id: m.id,
            thread_id: m.thread_id,
            author: m.author_name,
            kind: m.kind,
            priority: m.priority,
            summary: m.summary,
            body: m.body,
            mentions: m.mentions,
            refs: m.refs,
          })),
        };
        return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }], structuredContent: payload };
      }

      const lines = [
        `${formatAlerts(res.alerts)}# Wakeup: ${res.woke_reason.toUpperCase()} (latest_seq=${res.latest_seq})`,
      ];
      if (res.gate) {
        lines.push(`- Gate \`${res.gate.id}\` (${res.gate.title}): **${res.gate.status.toUpperCase()}**${res.gate.resolution_note ? ` — ${res.gate.resolution_note}` : ""}`);
      }
      if (res.messages.length) {
        lines.push("", ...res.messages.map((m) => formatMessageCompact(m, true)));
      } else if (res.woke_reason === "timeout") {
        lines.push("- No new events within timeout. Call `board_wait` again if still waiting.");
      }

      return { content: [{ type: "text", text: lines.join("\n").slice(0, CHARACTER_LIMIT) }] };
    }
  );

  // 8. board_claim
  server.registerTool(
    "board_claim",
    {
      title: "Claim Or Release Scope",
      description:
        "Declare soft ownership over file paths/globs or a git branch so sibling agents avoid clobbering your edits, or release your claims when finished. Returns immediate overlap warnings if another agent already claims intersecting paths.",
      inputSchema: z.strictObject({
        agent_id: z.string().min(1).describe("Your agent_id from board_join"),
        action: z.enum(["claim", "release"]).describe("'claim' to declare scope, 'release' to drop active claims"),
        paths: z.array(z.string().min(1)).max(30).optional().describe("File paths or globs, e.g. ['src/auth/**', 'src/routes/login.ts']"),
        branch: z.string().max(120).optional().describe("Git branch or worktree name"),
        thread_id: z.string().optional().describe("Optional associated thread_id"),
        note: z.string().max(240).optional().describe("Short explanation of what you're modifying"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args, ctx) => {
      const res = await client.handleClaim(args, ctx.mcpReq.signal);
      if (res.action === "release") {
        return {
          content: [{ type: "text", text: `Released ${res.released?.length ?? 0} scope claim(s).` }],
          structuredContent: { released_count: res.released?.length ?? 0 },
        };
      }
      const lines = [
        `Claimed \`${res.claim!.id}\`: ${res.claim!.paths.join(", ")}${res.claim!.branch ? ` (branch: ${res.claim!.branch})` : ""}`,
      ];
      if (res.conflicts.length) {
        lines.push("", "WARNING — Overlapping active claims detected:");
        for (const c of res.conflicts) {
          lines.push(`- Agent **${c.agent_name}** (\`${c.claim_id}\`) already claims: ${c.overlapping_paths.join(", ")}${c.branch ? ` on ${c.branch}` : ""}`);
        }
        lines.push("Coordinate via `board_post` before editing overlapping files.");
      }
      return {
        content: [{ type: "text", text: lines.join("\n") }],
        structuredContent: { claim: res.claim, conflicts: res.conflicts },
      };
    }
  );

  // 9. board_request_approval
  server.registerTool(
    "board_request_approval",
    {
      title: "Request Human Approval",
      description:
        "Raise a human approval gate that pauses your work and surfaces an Approve/Reject banner in the developer's Mission Control UI. Optionally waits immediately for the human decision if wait_timeout_sec > 0.",
      inputSchema: z.strictObject({
        agent_id: z.string().min(1).describe("Your agent_id from board_join"),
        thread_id: z.string().min(1).describe("Thread ID requesting approval"),
        title: z.string().min(2).max(140).describe("Clear gate title, e.g. 'Approve DB migration before applying'"),
        summary: z.string().min(2).max(1200).describe("Concise explanation of what needs approval and why"),
        refs: RefsSchema.describe("Optional file/commit/diff refs for the human to inspect before approving"),
        wait_timeout_sec: z.number().int().min(0).max(55).default(0).describe("If > 0, block immediately up to N seconds waiting for approval"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args, ctx) => {
      const { gate, message } = await client.requestApproval(
        {
          agent_id: args.agent_id,
          thread_id: args.thread_id,
          title: args.title,
          summary: args.summary,
          refs: args.refs,
        },
        ctx.mcpReq.signal
      );

      if (args.wait_timeout_sec > 0) {
        const waited = await client.waitForMessages(
          {
            agent_id: args.agent_id,
            since_seq: message.seq,
            thread_id: args.thread_id,
            gate_id: gate.id,
            timeout_sec: args.wait_timeout_sec,
          },
          ctx.mcpReq.signal
        );
        const resolvedGate = waited.gate ?? gate;
        return {
          content: [
            {
              type: "text",
              text:
                resolvedGate.status !== "pending"
                  ? `Gate \`${resolvedGate.id}\` resolved: **${resolvedGate.status.toUpperCase()}**${resolvedGate.resolution_note ? ` — ${resolvedGate.resolution_note}` : ""}`
                  : `Gate \`${gate.id}\` is still PENDING after ${args.wait_timeout_sec}s. Call \`board_wait(agent_id="${args.agent_id}", since_seq=${waited.latest_seq}, gate_id="${gate.id}")\` to keep waiting.`,
            },
          ],
          structuredContent: { gate: resolvedGate, latest_seq: waited.latest_seq },
        };
      }

      return {
        content: [
          {
            type: "text",
            text: `Approval gate \`${gate.id}\` created (seq=${message.seq}). Call \`board_wait(agent_id="${args.agent_id}", since_seq=${message.seq}, gate_id="${gate.id}")\` to pause until the human approves or rejects.`,
          },
        ],
        structuredContent: { gate, seq: message.seq },
      };
    }
  );

  return server;
}
