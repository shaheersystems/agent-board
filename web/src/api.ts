import type {
  Agent,
  ApprovalGate,
  Board,
  ConnectSnippets,
  FileSnippetResult,
  GitDiffResult,
  GitInfo,
  Message,
  MessageKind,
  MessagePriority,
  SnapshotResponse,
  Thread,
  ThreadStatus,
} from "./types";

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  listBoards: () => apiJson<{ boards: Board[] }>("/api/boards"),

  ensureBoard: (input: { repo_path?: string; name?: string }) =>
    apiJson<{ board: Board }>("/api/boards/ensure", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  getSnapshot: (boardId: string) =>
    apiJson<SnapshotResponse>(`/api/boards/${encodeURIComponent(boardId)}/snapshot`),

  searchMessages: (boardId: string, q: string) =>
    apiJson<{ messages: Message[]; latest_seq: number }>(
      `/api/boards/${encodeURIComponent(boardId)}/messages?q=${encodeURIComponent(q)}`
    ),

  updateBoard: (boardId: string, patch: { paused?: boolean; pause_reason?: string | null; loop_threshold?: number }) =>
    apiJson<{ board: Board }>(`/api/boards/${encodeURIComponent(boardId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  setAgentPaused: (boardId: string, agentId: string, paused: boolean) =>
    apiJson<{ agent: Agent }>(`/api/boards/${encodeURIComponent(boardId)}/agents/${encodeURIComponent(agentId)}`, {
      method: "PATCH",
      body: JSON.stringify({ paused }),
    }),

  createThread: (boardId: string, input: { title: string; goal: string; branch?: string }) =>
    apiJson<Thread>(`/api/boards/${encodeURIComponent(boardId)}/threads`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  updateThread: (
    boardId: string,
    threadId: string,
    patch: { status?: ThreadStatus; paused?: boolean; reset_breaker?: boolean }
  ) =>
    apiJson<Thread>(`/api/boards/${encodeURIComponent(boardId)}/threads/${encodeURIComponent(threadId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  postHumanMessage: (
    boardId: string,
    input: {
      thread_id?: string | null;
      summary: string;
      body?: string;
      mentions?: string[];
      priority?: MessagePriority;
      kind?: MessageKind;
    }
  ) =>
    apiJson<{ message: Message }>(`/api/boards/${encodeURIComponent(boardId)}/messages`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  resolveGate: (boardId: string, gateId: string, decision: "approved" | "rejected", note?: string) =>
    apiJson<{ gate: ApprovalGate; message: Message }>(
      `/api/boards/${encodeURIComponent(boardId)}/gates/${encodeURIComponent(gateId)}/resolve`,
      {
        method: "POST",
        body: JSON.stringify({ decision, note }),
      }
    ),

  getGitInfo: (boardId: string) =>
    apiJson<GitInfo>(`/api/boards/${encodeURIComponent(boardId)}/git/info`),

  getFileSnippet: (boardId: string, ref: string) =>
    apiJson<FileSnippetResult>(
      `/api/boards/${encodeURIComponent(boardId)}/git/file?ref=${encodeURIComponent(ref)}`
    ),

  getGitDiff: (
    boardId: string,
    opts: { commit?: string; base?: string; head?: string; branch?: string; file?: string }
  ) => {
    const params = new URLSearchParams();
    if (opts.commit) params.set("commit", opts.commit);
    if (opts.base) params.set("base", opts.base);
    if (opts.head) params.set("head", opts.head);
    if (opts.branch) params.set("branch", opts.branch);
    if (opts.file) params.set("file", opts.file);
    return apiJson<GitDiffResult>(
      `/api/boards/${encodeURIComponent(boardId)}/git/diff?${params.toString()}`
    );
  },

  getConnectSnippets: (boardId: string) =>
    apiJson<ConnectSnippets>(`/api/boards/${encodeURIComponent(boardId)}/connect`),
};
