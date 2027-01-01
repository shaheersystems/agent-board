import { deriveBoardId, detectRepoRoot, makeId, normalizeRepoPath } from "./config.ts";
import type { BoardDatabase } from "./db.ts";
import type { BoardEventBus } from "./events.ts";
import type {
  Agent,
  ApprovalGate,
  Board,
  BoardSnapshot,
  Message,
  MessageKind,
  MessagePriority,
  MessageRefs,
  ProtocolAlert,
  ScopeClaim,
  Thread,
  ThreadStatus,
} from "./types.ts";

function normalizeMentions(mentions?: string[]): string[] {
  if (!mentions) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const m of mentions) {
    const clean = m.trim().replace(/^@+/, "").toLowerCase();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }
  return result;
}

function extractInlineMentions(text: string): string[] {
  const matches = text.match(/@([a-zA-Z0-9_-]{2,32})/g) ?? [];
  return matches.map((m) => m.slice(1).toLowerCase());
}

/**
 * Simple glob/prefix overlap check so sibling agents get early warnings on overlapping scopes.
 */
function pathsOverlap(a: string, b: string): boolean {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").replace(/\*+$/, "");
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  return na === nb || na.startsWith(nb + "/") || nb.startsWith(na + "/") || a === "*" || b === "*";
}

export interface JoinBoardInput {
  name: string;
  role: string;
  harness: string;
  model?: string;
  branch?: string;
  worktree_path?: string;
}

export interface PostAgentMessageInput {
  agent_id: string;
  thread_id: string;
  kind: Exclude<MessageKind, "approval_gate" | "directive">;
  summary: string;
  body?: string;
  mentions?: string[];
  refs?: MessageRefs;
  reply_to_id?: string;
}

export interface PostHumanMessageInput {
  thread_id?: string | null;
  summary: string;
  body?: string;
  mentions?: string[];
  priority?: MessagePriority;
  kind?: MessageKind;
  refs?: MessageRefs;
  reply_to_id?: string;
}

export interface ReadUpdatesInput {
  agent_id?: string;
  since_seq?: number;
  thread_id?: string;
  mentions_only?: boolean;
  include_body?: boolean;
  message_id?: string;
  limit?: number;
}

export interface WaitForMessagesInput {
  agent_id: string;
  since_seq: number;
  thread_id?: string;
  mentions_only?: boolean;
  gate_id?: string;
  timeout_sec?: number;
}

export interface ClaimScopeInput {
  agent_id: string;
  action: "claim" | "release";
  paths?: string[];
  branch?: string;
  thread_id?: string;
  note?: string;
}

export interface RequestApprovalInput {
  agent_id: string;
  thread_id: string;
  title: string;
  summary: string;
  refs?: MessageRefs;
}

export class AgentBoardService {
  constructor(
    readonly db: BoardDatabase,
    readonly events: BoardEventBus
  ) {}

  // ---- Boards ----

  listBoards(): Board[] {
    return this.db.listBoards();
  }

  ensureBoard(input: { board_id?: string; repo_path?: string; name?: string }): Board {
    if (input.board_id) {
      const existing = this.db.getBoard(input.board_id);
      if (existing) return existing;
    }
    if (input.repo_path) {
      const normalized = normalizeRepoPath(input.repo_path);
      const byPath = this.db.getBoardByRepoPath(normalized);
      if (byPath) return byPath;
      const derived = deriveBoardId(normalized);
      const board = this.db.upsertBoard({
        id: input.board_id ?? derived.id,
        name: input.name ?? derived.name,
        repo_path: normalized,
      });
      this.events.emit({ type: "board_updated", board_id: board.id, board });
      return board;
    }
    if (input.board_id) {
      const board = this.db.upsertBoard({
        id: input.board_id,
        name: input.name ?? input.board_id,
        repo_path: null,
      });
      this.events.emit({ type: "board_updated", board_id: board.id, board });
      return board;
    }
    const cwdRoot = detectRepoRoot(process.cwd());
    const derived = deriveBoardId(cwdRoot);
    return this.ensureBoard({ board_id: derived.id, repo_path: cwdRoot, name: derived.name });
  }

  getBoardOrThrow(boardId: string): Board {
    const board = this.db.getBoard(boardId);
    if (!board) throw new Error(`Board not found: ${boardId}`);
    return board;
  }

  getSnapshot(boardId: string): BoardSnapshot {
    const board = this.getBoardOrThrow(boardId);
    return {
      board,
      latest_seq: this.db.getLatestSeq(boardId),
      agents: this.db.listAgents(boardId),
      threads: this.db.listThreads(boardId),
      claims: this.db.listClaims(boardId, true),
      gates: this.db.listGates(boardId),
      urgent_directives: this.db.listUrgentDirectives(boardId, 0, 5),
    };
  }

  setBoardPaused(boardId: string, paused: boolean, reason?: string | null): Board {
    const board = this.db.updateBoardControls(boardId, { paused, pause_reason: paused ? (reason ?? "Paused by human supervisor") : null });
    if (!board) throw new Error(`Board not found: ${boardId}`);
    this.events.emit({ type: "board_updated", board_id: boardId, board });
    return board;
  }

  updateBoardSettings(boardId: string, patch: { loop_threshold?: number }): Board {
    const board = this.db.updateBoardControls(boardId, patch);
    if (!board) throw new Error(`Board not found: ${boardId}`);
    this.events.emit({ type: "board_updated", board_id: boardId, board });
    return board;
  }

  // ---- Alerts / Guardrails ----

  getProtocolAlerts(boardId: string, opts?: { agentId?: string; threadId?: string; sinceSeq?: number }): ProtocolAlert[] {
    const alerts: ProtocolAlert[] = [];
    const board = this.getBoardOrThrow(boardId);

    if (board.paused) {
      alerts.push({
        code: "PAUSED_BY_HUMAN",
        message: `Board is paused by human supervisor${board.pause_reason ? `: ${board.pause_reason}` : ""}. Stop posting and wait for resume.`,
      });
    }

    if (opts?.agentId) {
      const agent = this.db.getAgent(opts.agentId);
      if (agent?.paused) {
        alerts.push({
          code: "PAUSED_BY_HUMAN",
          message: `Agent '${agent.name}' is individually paused by human supervisor. Stop and wait for resume.`,
        });
      }
    }

    if (opts?.threadId) {
      const thread = this.db.getThread(opts.threadId);
      if (thread?.paused) {
        alerts.push({
          code: "PAUSED_BY_HUMAN",
          message: `Thread '${thread.title}' (${thread.id}) is paused by human supervisor.`,
          thread_id: thread.id,
        });
      }
      if (thread?.breaker_tripped) {
        alerts.push({
          code: "LOOP_BREAKER_TRIPPED",
          message: `Loop circuit breaker tripped on thread '${thread.title}' (${thread.id}): ${thread.breaker_reason ?? "consecutive agent turn limit reached"}. Wait for human unblock.`,
          thread_id: thread.id,
        });
      }
    }

    const directives = this.db.listUrgentDirectives(boardId, opts?.sinceSeq ?? 0, 5);
    for (const dir of directives) {
      alerts.push({
        code: "HUMAN_DIRECTIVE",
        message: `[seq ${dir.seq}] ${dir.summary}${dir.body ? ` — ${dir.body}` : ""}`,
        seq: dir.seq,
        thread_id: dir.thread_id,
      });
    }

    return alerts;
  }

  // ---- Agents ----

  joinBoard(boardId: string, input: JoinBoardInput): {
    agent: Agent;
    snapshot: BoardSnapshot;
    alerts: ProtocolAlert[];
  } {
    this.getBoardOrThrow(boardId);
    const slug = input.name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 18) || "agent";
    const id = `ag_${slug}_${crypto.randomUUID().slice(0, 4)}`;
    const agent = this.db.upsertAgent({
      id,
      board_id: boardId,
      name: input.name.trim(),
      role: input.role.trim(),
      harness: input.harness.trim(),
      model: input.model?.trim() ?? null,
      branch: input.branch?.trim() ?? null,
      worktree_path: input.worktree_path?.trim() ?? null,
      status: "working",
    });
    this.events.emit({ type: "agent_updated", board_id: boardId, agent });
    const snapshot = this.getSnapshot(boardId);
    const alerts = this.getProtocolAlerts(boardId, { agentId: agent.id });
    return { agent, snapshot, alerts };
  }

  setAgentPaused(boardId: string, agentId: string, paused: boolean): Agent {
    const existing = this.db.getAgent(agentId);
    if (!existing || existing.board_id !== boardId) {
      throw new Error(`Agent not found: ${agentId}`);
    }
    const agent = this.db.updateAgentState(agentId, { paused, status: paused ? "paused" : "working" })!;
    this.events.emit({ type: "agent_updated", board_id: boardId, agent });
    return agent;
  }

  // ---- Threads ----

  createThread(
    boardId: string,
    input: { agent_id?: string; title: string; goal: string; status?: ThreadStatus; branch?: string }
  ): Thread {
    this.getBoardOrThrow(boardId);
    if (input.agent_id) {
      const agent = this.db.touchAgent(input.agent_id, "working");
      if (agent) this.events.emit({ type: "agent_updated", board_id: boardId, agent });
    }
    const thread = this.db.createThread({
      id: makeId("th"),
      board_id: boardId,
      title: input.title.trim(),
      goal: input.goal.trim(),
      status: input.status ?? "open",
      branch: input.branch?.trim() ?? null,
      owner_agent_id: input.agent_id ?? null,
    });
    this.events.emit({ type: "thread_updated", board_id: boardId, thread });
    return thread;
  }

  updateThread(
    boardId: string,
    threadId: string,
    patch: {
      agent_id?: string;
      status?: ThreadStatus;
      summary?: string;
      branch?: string;
      owner_agent_id?: string | null;
      paused?: boolean;
      reset_breaker?: boolean;
    }
  ): Thread {
    const existing = this.db.getThread(threadId);
    if (!existing || existing.board_id !== boardId) {
      throw new Error(`Thread not found: ${threadId}`);
    }
    if (patch.agent_id) {
      const agent = this.db.touchAgent(patch.agent_id, "working");
      if (agent) this.events.emit({ type: "agent_updated", board_id: boardId, agent });
    }
    const thread = this.db.updateThread(threadId, {
      status: patch.status,
      summary: patch.summary,
      branch: patch.branch,
      owner_agent_id: patch.owner_agent_id,
      paused: patch.paused,
      ...(patch.reset_breaker
        ? { breaker_tripped: false, breaker_reason: null, consecutive_agent_turns: 0 }
        : {}),
    })!;
    this.events.emit({ type: "thread_updated", board_id: boardId, thread });
    return thread;
  }

  // ---- Messages ----

  postAgentMessage(
    boardId: string,
    input: PostAgentMessageInput
  ): {
    blocked: boolean;
    message?: Message;
    thread: Thread;
    alerts: ProtocolAlert[];
  } {
    const board = this.getBoardOrThrow(boardId);
    const agent = this.db.getAgent(input.agent_id);
    if (!agent || agent.board_id !== boardId) {
      throw new Error(`Unknown agent_id '${input.agent_id}'. Call board_join first.`);
    }
    const thread = this.db.getThread(input.thread_id);
    if (!thread || thread.board_id !== boardId) {
      throw new Error(`Thread not found: '${input.thread_id}'. Call board_brief or board_create_thread.`);
    }

    // Check pause or tripped breaker BEFORE allowing write
    const preAlerts = this.getProtocolAlerts(boardId, { agentId: agent.id, threadId: thread.id });
    const blockingAlert = preAlerts.find(
      (a) => a.code === "PAUSED_BY_HUMAN" || a.code === "LOOP_BREAKER_TRIPPED"
    );
    if (blockingAlert) {
      return { blocked: true, thread, alerts: preAlerts };
    }

    // Loop detection: consecutive non-status agent turns without human input
    const nextTurns = input.kind === "status" ? thread.consecutive_agent_turns : thread.consecutive_agent_turns + 1;
    const willTripBreaker = nextTurns > board.loop_threshold;

    if (willTripBreaker) {
      const reason = `Exceeded ${board.loop_threshold} consecutive agent turns without human input`;
      const trippedThread = this.db.updateThread(thread.id, {
        breaker_tripped: true,
        breaker_reason: reason,
        status: "blocked",
      })!;
      this.events.emit({ type: "thread_updated", board_id: boardId, thread: trippedThread });

      const sysMsg = this.db.insertMessage({
        id: makeId("msg"),
        board_id: boardId,
        thread_id: thread.id,
        author_agent_id: null,
        author_name: "breaker",
        author_role: "system",
        author_type: "system",
        kind: "blocker",
        priority: "urgent",
        summary: `Loop circuit breaker tripped (${board.loop_threshold} agent turns)`,
        body: `Agent '${agent.name}' attempted turn #${nextTurns}. Thread paused automatically to prevent an agent-to-agent loop. Click **Unblock Breaker** to continue.`,
        mentions: ["human"],
        raw_ax: { event: "LOOP_BREAKER_TRIPPED", attempted_by: agent.id, threshold: board.loop_threshold },
      });
      this.events.emit({ type: "message", board_id: boardId, message: sysMsg });

      const updatedAgent = this.db.touchAgent(agent.id, "blocked")!;
      this.events.emit({ type: "agent_updated", board_id: boardId, agent: updatedAgent });

      return {
        blocked: true,
        thread: trippedThread,
        alerts: this.getProtocolAlerts(boardId, { agentId: agent.id, threadId: thread.id }),
      };
    }

    const combinedMentions = normalizeMentions([
      ...(input.mentions ?? []),
      ...extractInlineMentions(input.summary),
      ...extractInlineMentions(input.body ?? ""),
    ]);

    const rawAx = {
      tool: "board_post",
      agent_id: agent.id,
      thread_id: thread.id,
      kind: input.kind,
      summary: input.summary,
      ...(input.body ? { body: input.body } : {}),
      ...(combinedMentions.length ? { mentions: combinedMentions } : {}),
      ...(input.refs ? { refs: input.refs } : {}),
      ...(input.reply_to_id ? { reply_to_id: input.reply_to_id } : {}),
    };

    const message = this.db.insertMessage({
      id: makeId("msg"),
      board_id: boardId,
      thread_id: thread.id,
      author_agent_id: agent.id,
      author_name: agent.name,
      author_role: agent.role,
      author_type: "agent",
      kind: input.kind,
      priority: input.kind === "blocker" ? "urgent" : "normal",
      summary: input.summary.trim(),
      body: input.body?.trim() || null,
      mentions: combinedMentions,
      refs: input.refs ?? null,
      reply_to_id: input.reply_to_id ?? null,
      raw_ax: rawAx,
    });

    const nextThreadStatus: ThreadStatus =
      input.kind === "blocker"
        ? "blocked"
        : input.kind === "review"
          ? "needs_review"
          : thread.status === "open"
            ? "in_progress"
            : thread.status;

    const updatedThread = this.db.updateThread(thread.id, {
      consecutive_agent_turns: nextTurns,
      status: nextThreadStatus,
    })!;

    const updatedAgent = this.db.touchAgent(agent.id, input.kind === "blocker" ? "blocked" : "working")!;
    this.events.emit({ type: "agent_updated", board_id: boardId, agent: updatedAgent });
    this.events.emit({ type: "thread_updated", board_id: boardId, thread: updatedThread });
    this.events.emit({ type: "message", board_id: boardId, message });

    return {
      blocked: false,
      message,
      thread: updatedThread,
      alerts: this.getProtocolAlerts(boardId, { agentId: agent.id, threadId: thread.id }),
    };
  }

  postHumanMessage(boardId: string, input: PostHumanMessageInput): Message {
    this.getBoardOrThrow(boardId);
    const threadId = input.thread_id ?? null;
    if (threadId) {
      const thread = this.db.getThread(threadId);
      if (!thread || thread.board_id !== boardId) {
        throw new Error(`Thread not found: ${threadId}`);
      }
      // Human participation resets loop counter & unblocks breaker!
      const updatedThread = this.db.updateThread(threadId, {
        consecutive_agent_turns: 0,
        breaker_tripped: false,
        breaker_reason: null,
        status: thread.status === "blocked" ? "in_progress" : thread.status,
      })!;
      this.events.emit({ type: "thread_updated", board_id: boardId, thread: updatedThread });
    }

    const priority: MessagePriority = input.priority ?? "normal";
    const kind: MessageKind = input.kind ?? (priority === "urgent" ? "directive" : "decision");
    const mentions = normalizeMentions([
      ...(input.mentions ?? []),
      ...extractInlineMentions(input.summary),
      ...extractInlineMentions(input.body ?? ""),
    ]);

    const message = this.db.insertMessage({
      id: makeId("msg"),
      board_id: boardId,
      thread_id: threadId,
      author_agent_id: null,
      author_name: "human",
      author_role: "supervisor",
      author_type: "human",
      kind,
      priority,
      summary: input.summary.trim(),
      body: input.body?.trim() || null,
      mentions,
      refs: input.refs ?? null,
      reply_to_id: input.reply_to_id ?? null,
      raw_ax: {
        source: "human_supervisor",
        priority,
        kind,
        mentions,
        summary: input.summary.trim(),
        ...(input.body ? { body: input.body.trim() } : {}),
      },
    });
    this.events.emit({ type: "message", board_id: boardId, message });
    return message;
  }

  // ---- Delta Read & Blocking Wait ----

  readUpdates(boardId: string, input: ReadUpdatesInput): {
    latest_seq: number;
    messages: Message[];
    alerts: ProtocolAlert[];
    pending_gates: ApprovalGate[];
  } {
    this.getBoardOrThrow(boardId);
    let agent: Agent | null = null;
    if (input.agent_id) {
      agent = this.db.touchAgent(input.agent_id);
      if (agent) this.events.emit({ type: "agent_updated", board_id: boardId, agent });
    }

    // Direct single-message lookup (on-demand full body fetch)
    if (input.message_id) {
      const single = this.db.getMessageById(boardId, input.message_id);
      return {
        latest_seq: this.db.getLatestSeq(boardId),
        messages: single ? [single] : [],
        alerts: this.getProtocolAlerts(boardId, { agentId: input.agent_id, threadId: single?.thread_id ?? input.thread_id, sinceSeq: input.since_seq }),
        pending_gates: this.db.listGates(boardId, "pending"),
      };
    }

    const rawMessages = this.db.listMessages({
      boardId,
      sinceSeq: input.since_seq ?? 0,
      threadId: input.thread_id,
      limit: input.limit ?? 50,
    });

    const filtered = input.mentions_only && agent
      ? rawMessages.filter((m) => {
          const targets = m.mentions;
          return (
            m.priority === "urgent" ||
            m.author_type === "human" ||
            targets.includes("all") ||
            targets.includes(agent!.name.toLowerCase()) ||
            targets.includes(agent!.role.toLowerCase())
          );
        })
      : rawMessages;

    const latestSeq = filtered.length > 0
      ? filtered[filtered.length - 1]!.seq
      : this.db.getLatestSeq(boardId);

    const alerts = this.getProtocolAlerts(boardId, {
      agentId: input.agent_id,
      threadId: input.thread_id,
      sinceSeq: input.since_seq ?? 0,
    });

    return {
      latest_seq: latestSeq,
      messages: filtered,
      alerts,
      pending_gates: this.db.listGates(boardId, "pending"),
    };
  }

  async waitForMessages(
    boardId: string,
    input: WaitForMessagesInput,
    signal?: AbortSignal
  ): Promise<{
    woke_reason: "message" | "gate_resolved" | "paused" | "directive" | "timeout";
    latest_seq: number;
    messages: Message[];
    gate?: ApprovalGate | null;
    alerts: ProtocolAlert[];
  }> {
    this.getBoardOrThrow(boardId);
    const agent = this.db.getAgent(input.agent_id);
    if (!agent || agent.board_id !== boardId) {
      throw new Error(`Unknown agent_id '${input.agent_id}'. Call board_join first.`);
    }

    const timeoutMs = Math.min(Math.max((input.timeout_sec ?? 30) * 1000, 1000), 55_000);

    // 1. Check immediate conditions BEFORE sleeping
    if (input.gate_id) {
      const gate = this.db.getGate(input.gate_id);
      if (gate && gate.status !== "pending") {
        return {
          woke_reason: "gate_resolved",
          latest_seq: this.db.getLatestSeq(boardId),
          messages: this.readUpdates(boardId, { agent_id: agent.id, since_seq: input.since_seq, thread_id: input.thread_id }).messages,
          gate,
          alerts: this.getProtocolAlerts(boardId, { agentId: agent.id, threadId: input.thread_id, sinceSeq: input.since_seq }),
        };
      }
    }

    const immediate = this.readUpdates(boardId, {
      agent_id: agent.id,
      since_seq: input.since_seq,
      thread_id: input.thread_id,
      mentions_only: input.mentions_only,
    });

    if (immediate.alerts.some((a) => a.code === "PAUSED_BY_HUMAN")) {
      return { woke_reason: "paused", latest_seq: immediate.latest_seq, messages: immediate.messages, alerts: immediate.alerts };
    }
    if (immediate.messages.some((m) => m.author_agent_id !== agent.id)) {
      const hasDirective = immediate.messages.some((m) => m.priority === "urgent" && m.author_type === "human");
      return {
        woke_reason: hasDirective ? "directive" : "message",
        latest_seq: immediate.latest_seq,
        messages: immediate.messages,
        alerts: immediate.alerts,
      };
    }

    // 2. Mark agent as waiting and listen on EventBus
    const waitingAgent = this.db.touchAgent(agent.id, "waiting")!;
    this.events.emit({ type: "agent_updated", board_id: boardId, agent: waitingAgent });

    const matchedEvent = await this.events.waitFor(
      (ev) => {
        if (ev.board_id !== boardId) return false;
        if (ev.type === "board_updated" && ev.board.paused) return true;
        if (ev.type === "agent_updated" && ev.agent.id === agent.id && ev.agent.paused) return true;
        if (ev.type === "gate_updated") {
          if (input.gate_id && ev.gate.id === input.gate_id && ev.gate.status !== "pending") return true;
          if (!input.gate_id && ev.gate.requested_by_agent_id === agent.id && ev.gate.status !== "pending") return true;
        }
        if (ev.type === "message") {
          const msg = ev.message;
          if (msg.seq <= input.since_seq) return false;
          if (msg.author_agent_id === agent.id) return false;
          if (msg.priority === "urgent" && msg.author_type === "human") return true;
          if (input.thread_id && msg.thread_id !== input.thread_id) return false;
          if (input.mentions_only) {
            return (
              msg.author_type === "human" ||
              msg.mentions.includes("all") ||
              msg.mentions.includes(agent.name.toLowerCase()) ||
              msg.mentions.includes(agent.role.toLowerCase())
            );
          }
          return true;
        }
        return false;
      },
      timeoutMs,
      signal
    );

    // Restore agent status unless still paused/blocked
    const latestAgent = this.db.getAgent(agent.id);
    if (latestAgent && !latestAgent.paused && latestAgent.status === "waiting") {
      const activeAgent = this.db.touchAgent(agent.id, "working")!;
      this.events.emit({ type: "agent_updated", board_id: boardId, agent: activeAgent });
    }

    const finalRead = this.readUpdates(boardId, {
      agent_id: agent.id,
      since_seq: input.since_seq,
      thread_id: input.thread_id,
      mentions_only: input.mentions_only,
    });
    const gate = input.gate_id ? this.db.getGate(input.gate_id) : null;

    let wokeReason: "message" | "gate_resolved" | "paused" | "directive" | "timeout" = "timeout";
    if (matchedEvent?.type === "board_updated" || matchedEvent?.type === "agent_updated") {
      wokeReason = "paused";
    } else if (matchedEvent?.type === "gate_updated") {
      wokeReason = "gate_resolved";
    } else if (matchedEvent?.type === "message") {
      wokeReason = matchedEvent.message.priority === "urgent" && matchedEvent.message.author_type === "human"
        ? "directive"
        : "message";
    }

    return {
      woke_reason: wokeReason,
      latest_seq: finalRead.latest_seq,
      messages: finalRead.messages,
      gate,
      alerts: finalRead.alerts,
    };
  }

  // ---- Scope Claims ----

  handleClaim(boardId: string, input: ClaimScopeInput): {
    action: "claim" | "release";
    claim?: ScopeClaim;
    released?: ScopeClaim[];
    conflicts: Array<{ claim_id: string; agent_name: string; overlapping_paths: string[]; branch: string | null }>;
  } {
    this.getBoardOrThrow(boardId);
    const agent = this.db.getAgent(input.agent_id);
    if (!agent || agent.board_id !== boardId) {
      throw new Error(`Unknown agent_id '${input.agent_id}'. Call board_join first.`);
    }
    this.db.touchAgent(agent.id);

    if (input.action === "release") {
      const released = this.db.releaseClaims(boardId, agent.id, input.paths);
      for (const c of released) {
        this.events.emit({ type: "claim_updated", board_id: boardId, claim: c });
      }
      return { action: "release", released, conflicts: [] };
    }

    const paths = (input.paths ?? []).map((p) => p.trim()).filter(Boolean);
    if (paths.length === 0) {
      throw new Error("Provide at least one path or glob in 'paths' when action='claim'.");
    }

    const activeClaims = this.db.listClaims(boardId, true);
    const conflicts: Array<{ claim_id: string; agent_name: string; overlapping_paths: string[]; branch: string | null }> = [];
    for (const other of activeClaims) {
      if (other.agent_id === agent.id) continue;
      const overlap = paths.filter((p) => other.paths.some((op) => pathsOverlap(p, op)));
      if (overlap.length > 0) {
        conflicts.push({
          claim_id: other.id,
          agent_name: other.agent_name ?? other.agent_id,
          overlapping_paths: overlap,
          branch: other.branch,
        });
      }
    }

    const claim = this.db.createClaim({
      id: makeId("clm"),
      board_id: boardId,
      agent_id: agent.id,
      thread_id: input.thread_id ?? null,
      paths,
      branch: input.branch ?? agent.branch,
      note: input.note ?? null,
    });
    this.events.emit({ type: "claim_updated", board_id: boardId, claim });
    return { action: "claim", claim, conflicts };
  }

  // ---- Approval Gates ----

  requestApproval(boardId: string, input: RequestApprovalInput): { gate: ApprovalGate; message: Message } {
    this.getBoardOrThrow(boardId);
    const agent = this.db.getAgent(input.agent_id);
    if (!agent || agent.board_id !== boardId) {
      throw new Error(`Unknown agent_id '${input.agent_id}'. Call board_join first.`);
    }
    const thread = this.db.getThread(input.thread_id);
    if (!thread || thread.board_id !== boardId) {
      throw new Error(`Thread not found: '${input.thread_id}'.`);
    }

    const gate = this.db.createGate({
      id: makeId("gate"),
      board_id: boardId,
      thread_id: thread.id,
      requested_by_agent_id: agent.id,
      title: input.title.trim(),
      summary: input.summary.trim(),
      refs: input.refs ?? null,
    });

    const message = this.db.insertMessage({
      id: makeId("msg"),
      board_id: boardId,
      thread_id: thread.id,
      author_agent_id: agent.id,
      author_name: agent.name,
      author_role: agent.role,
      author_type: "agent",
      kind: "approval_gate",
      priority: "urgent",
      summary: `Approval requested: ${gate.title}`,
      body: gate.summary,
      mentions: ["human"],
      refs: input.refs ?? null,
      gate_id: gate.id,
      raw_ax: {
        tool: "board_request_approval",
        gate_id: gate.id,
        agent_id: agent.id,
        thread_id: thread.id,
        title: gate.title,
        summary: gate.summary,
        refs: input.refs ?? null,
      },
    });

    const updatedAgent = this.db.touchAgent(agent.id, "blocked")!;
    const updatedThread = this.db.updateThread(thread.id, { status: "blocked" })!;
    this.events.emit({ type: "agent_updated", board_id: boardId, agent: updatedAgent });
    this.events.emit({ type: "thread_updated", board_id: boardId, thread: updatedThread });
    this.events.emit({ type: "gate_updated", board_id: boardId, gate });
    this.events.emit({ type: "message", board_id: boardId, message });

    return { gate, message };
  }

  resolveApproval(
    boardId: string,
    gateId: string,
    decision: "approved" | "rejected",
    note?: string | null
  ): { gate: ApprovalGate; message: Message } {
    const existing = this.db.getGate(gateId);
    if (!existing || existing.board_id !== boardId) {
      throw new Error(`Approval gate not found: ${gateId}`);
    }
    const gate = this.db.resolveGate(gateId, decision, note?.trim() || null, "human")!;
    const requester = this.db.getAgent(gate.requested_by_agent_id);
    if (requester) {
      const updatedAgent = this.db.touchAgent(requester.id, "working")!;
      this.events.emit({ type: "agent_updated", board_id: boardId, agent: updatedAgent });
    }
    const thread = this.db.getThread(gate.thread_id);
    if (thread) {
      const updatedThread = this.db.updateThread(thread.id, {
        status: decision === "approved" ? "in_progress" : "blocked",
        consecutive_agent_turns: 0,
        breaker_tripped: false,
        breaker_reason: null,
      })!;
      this.events.emit({ type: "thread_updated", board_id: boardId, thread: updatedThread });
    }

    const message = this.db.insertMessage({
      id: makeId("msg"),
      board_id: boardId,
      thread_id: gate.thread_id,
      author_agent_id: null,
      author_name: "human",
      author_role: "supervisor",
      author_type: "human",
      kind: "decision",
      priority: "urgent",
      summary: `Gate ${decision.toUpperCase()}: ${gate.title}`,
      body: note?.trim() || `Human supervisor ${decision} gate ${gate.id}.`,
      mentions: requester ? [requester.name.toLowerCase()] : ["all"],
      gate_id: gate.id,
      raw_ax: {
        source: "human_supervisor",
        gate_id: gate.id,
        decision,
        note: note?.trim() || null,
      },
    });

    this.events.emit({ type: "gate_updated", board_id: boardId, gate });
    this.events.emit({ type: "message", board_id: boardId, message });

    return { gate, message };
  }

  // ---- Brief (AX catch-up) ----

  getBrief(boardId: string, opts?: { agent_id?: string; thread_id?: string }): {
    board: Board;
    latest_seq: number;
    alerts: ProtocolAlert[];
    agents: Agent[];
    threads: Thread[];
    active_claims: ScopeClaim[];
    pending_gates: ApprovalGate[];
    recent_decisions: Message[];
    recent_activity: Message[];
  } {
    const board = this.getBoardOrThrow(boardId);
    if (opts?.agent_id) {
      const agent = this.db.touchAgent(opts.agent_id);
      if (agent) this.events.emit({ type: "agent_updated", board_id: boardId, agent });
    }
    const allThreads = this.db.listThreads(boardId);
    const threads = opts?.thread_id ? allThreads.filter((t) => t.id === opts.thread_id) : allThreads;
    const recentDecisions = this.db.listMessages({
      boardId,
      threadId: opts?.thread_id,
      kinds: ["decision", "plan", "blocker", "approval_gate", "directive"],
      limit: 12,
      descending: true,
    }).reverse();
    const recentActivity = this.db.listMessages({
      boardId,
      threadId: opts?.thread_id,
      limit: 15,
      descending: true,
    }).reverse();

    return {
      board,
      latest_seq: this.db.getLatestSeq(boardId),
      alerts: this.getProtocolAlerts(boardId, { agentId: opts?.agent_id, threadId: opts?.thread_id }),
      agents: this.db.listAgents(boardId),
      threads,
      active_claims: this.db.listClaims(boardId, true),
      pending_gates: this.db.listGates(boardId, "pending"),
      recent_decisions: recentDecisions,
      recent_activity: recentActivity,
    };
  }
}
