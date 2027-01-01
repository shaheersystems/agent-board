export type AgentStatus = "working" | "waiting" | "blocked" | "paused" | "offline";
export type ThreadStatus = "open" | "in_progress" | "needs_review" | "blocked" | "done";
export type MessageKind =
  | "plan"
  | "handoff"
  | "review"
  | "question"
  | "decision"
  | "blocker"
  | "status"
  | "artifact"
  | "approval_gate"
  | "directive";
export type AuthorType = "agent" | "human" | "system";
export type MessagePriority = "normal" | "urgent";
export type GateStatus = "pending" | "approved" | "rejected";

export interface MessageRefs {
  files?: string[];
  commit?: string;
  branch?: string;
  diff_base?: string;
  diff_head?: string;
}

export interface Board {
  id: string;
  name: string;
  repo_path: string | null;
  paused: boolean;
  pause_reason: string | null;
  loop_threshold: number;
  created_at: string;
  updated_at: string;
}

export interface Agent {
  id: string;
  board_id: string;
  name: string;
  role: string;
  harness: string;
  model: string | null;
  branch: string | null;
  worktree_path: string | null;
  status: AgentStatus;
  paused: boolean;
  last_seen_at: string;
  created_at: string;
}

export interface Thread {
  id: string;
  board_id: string;
  title: string;
  goal: string;
  status: ThreadStatus;
  branch: string | null;
  owner_agent_id: string | null;
  summary: string | null;
  paused: boolean;
  breaker_tripped: boolean;
  breaker_reason: string | null;
  consecutive_agent_turns: number;
  last_message_seq: number;
  created_at: string;
  updated_at: string;
}

export interface Message {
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
  mentions: string[];
  refs: MessageRefs | null;
  reply_to_id: string | null;
  gate_id: string | null;
  raw_ax: Record<string, unknown> | null;
  created_at: string;
}

export interface ScopeClaim {
  id: string;
  board_id: string;
  agent_id: string;
  agent_name?: string;
  thread_id: string | null;
  paths: string[];
  branch: string | null;
  note: string | null;
  active: boolean;
  created_at: string;
  released_at: string | null;
}

export interface ApprovalGate {
  id: string;
  board_id: string;
  thread_id: string;
  requested_by_agent_id: string;
  requested_by_name?: string;
  title: string;
  summary: string;
  refs: MessageRefs | null;
  status: GateStatus;
  resolution_note: string | null;
  resolved_by: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface SnapshotResponse {
  board: Board;
  latest_seq: number;
  agents: Agent[];
  threads: Thread[];
  claims: ScopeClaim[];
  gates: ApprovalGate[];
  urgent_directives: Message[];
  messages: Message[];
}

export interface GitInfo {
  is_git_repo: boolean;
  branch: string | null;
  dirty_count: number;
  recent_commits: Array<{ hash: string; subject: string; author: string; date: string }>;
}

export interface FileSnippetResult {
  path: string;
  resolved_path: string;
  start_line: number;
  end_line: number;
  total_lines: number;
  language: string;
  content: string;
  vscode_uri: string;
}

export interface GitDiffResult {
  title: string;
  base: string | null;
  head: string | null;
  commit: string | null;
  files: Array<{
    path: string;
    status: string;
    additions: number;
    deletions: number;
    hunks: string;
  }>;
  raw_diff: string;
  truncated: boolean;
}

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

export type InspectorTarget =
  | { kind: "file"; ref: string; message?: Message }
  | { kind: "diff"; commit?: string; base?: string; head?: string; branch?: string; file?: string; label: string; message?: Message }
  | { kind: "raw_ax"; message: Message }
  | { kind: "claims" };
