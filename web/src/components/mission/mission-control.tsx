"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/api";
import { ActivityStream } from "@/components/mission/activity-stream";
import { ConnectModal } from "@/components/mission/connect-modal";
import { InspectorDrawer } from "@/components/mission/inspector-drawer";
import { Sidebar } from "@/components/mission/sidebar";
import { SupervisorComposer } from "@/components/mission/supervisor-composer";
import { TopBar } from "@/components/mission/top-bar";
import type {
  Agent,
  ApprovalGate,
  Board,
  GitInfo,
  InspectorTarget,
  Message,
  ScopeClaim,
  Thread,
  ThreadStatus,
} from "@/types";

function upsertById<T extends { id: string }>(list: T[], item: T): T[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx === -1) return [item, ...list];
  const next = list.slice();
  next[idx] = item;
  return next;
}

export function MissionControl() {
  const [boards, setBoards] = useState<Board[]>([]);
  const [activeBoardId, setActiveBoardId] = useState<string | null>(null);

  const [board, setBoard] = useState<Board | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [claims, setClaims] = useState<ScopeClaim[]>([]);
  const [gates, setGates] = useState<ApprovalGate[]>([]);
  const [gitInfo, setGitInfo] = useState<GitInfo | null>(null);

  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [inspectorTarget, setInspectorTarget] = useState<InspectorTarget | null>({ kind: "claims" });
  const [showInspector, setShowInspector] = useState(true);
  const [showConnect, setShowConnect] = useState(false);
  const [connected, setConnected] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Message[] | null>(null);

  // Initial board discovery (reads ?board= on client)
  useEffect(() => {
    const initialParam = new URLSearchParams(window.location.search).get("board");
    api
      .listBoards()
      .then(({ boards: list }) => {
        setBoards(list);
        if (list.length > 0) {
          const picked =
            initialParam && list.some((b) => b.id === initialParam) ? initialParam : list[0]!.id;
          setActiveBoardId(picked);
        }
      })
      .catch(() => {
        setConnected(false);
      });
  }, []);

  // Load snapshot + Git info + live SSE stream when board changes
  useEffect(() => {
    if (!activeBoardId) return;
    let cancelled = false;

    const url = new URL(window.location.href);
    url.searchParams.set("board", activeBoardId);
    window.history.replaceState({}, "", url.toString());

    Promise.all([api.getSnapshot(activeBoardId), api.getGitInfo(activeBoardId)])
      .then(([snap, git]) => {
        if (cancelled) return;
        setBoard(snap.board);
        setAgents(snap.agents);
        setThreads(snap.threads);
        setMessages(snap.messages);
        setClaims(snap.claims.filter((c) => c.active));
        setGates(snap.gates);
        setGitInfo(git);
      })
      .catch(() => {
        if (!cancelled) setConnected(false);
      });

    const sse = new EventSource(`/api/boards/${encodeURIComponent(activeBoardId)}/events`);
    sse.addEventListener("connected", () => setConnected(true));
    sse.onerror = () => setConnected(false);

    sse.addEventListener("message", (ev) => {
      const parsed = JSON.parse((ev as MessageEvent).data) as { message: Message };
      setMessages((prev) =>
        prev.some((m) => m.id === parsed.message.id) ? prev : [...prev, parsed.message]
      );
    });

    sse.addEventListener("agent_updated", (ev) => {
      const parsed = JSON.parse((ev as MessageEvent).data) as { agent: Agent };
      setAgents((prev) => upsertById(prev, parsed.agent));
    });

    sse.addEventListener("thread_updated", (ev) => {
      const parsed = JSON.parse((ev as MessageEvent).data) as { thread: Thread };
      setThreads((prev) => upsertById(prev, parsed.thread));
    });

    sse.addEventListener("claim_updated", (ev) => {
      const parsed = JSON.parse((ev as MessageEvent).data) as { claim: ScopeClaim };
      setClaims((prev) => {
        if (!parsed.claim.active) return prev.filter((c) => c.id !== parsed.claim.id);
        return upsertById(prev, parsed.claim);
      });
    });

    sse.addEventListener("gate_updated", (ev) => {
      const parsed = JSON.parse((ev as MessageEvent).data) as { gate: ApprovalGate };
      setGates((prev) => upsertById(prev, parsed.gate));
    });

    sse.addEventListener("board_updated", (ev) => {
      const parsed = JSON.parse((ev as MessageEvent).data) as { board: Board };
      setBoard(parsed.board);
      setBoards((prev) => upsertById(prev, parsed.board));
    });

    return () => {
      cancelled = true;
      sse.close();
      setConnected(false);
    };
  }, [activeBoardId]);

  // Debounced FTS5 search
  useEffect(() => {
    if (!activeBoardId || !searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      void api
        .searchMessages(activeBoardId, searchQuery.trim())
        .then((res) => setSearchResults(res.messages));
    }, 180);
    return () => clearTimeout(timer);
  }, [activeBoardId, searchQuery]);

  const selectedThread = useMemo(
    () => threads.find((t) => t.id === selectedThreadId) ?? null,
    [threads, selectedThreadId]
  );

  const pendingGatesCount = useMemo(
    () => gates.filter((g) => g.status === "pending").length,
    [gates]
  );

  const trippedBreakersCount = useMemo(
    () => threads.filter((t) => t.breaker_tripped).length,
    [threads]
  );

  const handleInspect = useCallback((target: InspectorTarget) => {
    setInspectorTarget(target);
    setShowInspector(true);
  }, []);

  const handleToggleBoardPause = useCallback(async () => {
    if (!board) return;
    await api.updateBoard(board.id, { paused: !board.paused });
  }, [board]);

  const handleToggleAgentPause = useCallback(
    async (agent: Agent) => {
      if (!activeBoardId) return;
      await api.setAgentPaused(activeBoardId, agent.id, !agent.paused);
    },
    [activeBoardId]
  );

  const handleCreateThread = useCallback(
    async (input: { title: string; goal: string; branch?: string }) => {
      if (!activeBoardId) return;
      const created = await api.createThread(activeBoardId, input);
      setSelectedThreadId(created.id);
    },
    [activeBoardId]
  );

  const handleUpdateThread = useCallback(
    async (
      threadId: string,
      patch: { status?: ThreadStatus; paused?: boolean; reset_breaker?: boolean }
    ) => {
      if (!activeBoardId) return;
      await api.updateThread(activeBoardId, threadId, patch);
    },
    [activeBoardId]
  );

  const handleResolveGate = useCallback(
    async (gateId: string, decision: "approved" | "rejected", note?: string) => {
      if (!activeBoardId) return;
      await api.resolveGate(activeBoardId, gateId, decision, note);
    },
    [activeBoardId]
  );

  const handleSendHuman = useCallback(
    async (input: {
      thread_id: string | null;
      summary: string;
      body?: string;
      mentions: string[];
      priority: "normal" | "urgent";
      kind: "decision" | "directive" | "question";
    }) => {
      if (!activeBoardId) return;
      await api.postHumanMessage(activeBoardId, input);
    },
    [activeBoardId]
  );

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-page text-ink">
      <TopBar
        boards={boards}
        activeBoard={board}
        gitInfo={gitInfo}
        connected={connected}
        pendingGatesCount={pendingGatesCount}
        trippedBreakersCount={trippedBreakersCount}
        searchQuery={searchQuery}
        onSelectBoard={(id) => {
          setSelectedThreadId(null);
          setActiveBoardId(id);
        }}
        onSearchChange={setSearchQuery}
        onToggleBoardPause={() => void handleToggleBoardPause()}
        onOpenConnect={() => setShowConnect(true)}
        onOpenWorkingDiff={() =>
          handleInspect({ kind: "diff", label: "Working tree vs HEAD" })
        }
      />

      <div className="flex min-h-0 flex-1">
        <Sidebar
          agents={agents}
          threads={threads}
          claims={claims}
          selectedThreadId={selectedThreadId}
          onSelectThread={setSelectedThreadId}
          onToggleAgentPause={(a) => void handleToggleAgentPause(a)}
          onCreateThread={handleCreateThread}
          onOpenClaims={() => handleInspect({ kind: "claims" })}
        />

        <main className="flex min-w-0 flex-1 flex-col">
          <ActivityStream
            board={board}
            threads={threads}
            selectedThread={selectedThread}
            messages={searchResults ?? messages}
            gates={gates}
            searchQuery={searchQuery}
            onInspect={handleInspect}
            onResolveGate={handleResolveGate}
            onUpdateThread={handleUpdateThread}
            onOpenConnect={() => setShowConnect(true)}
          />

          <SupervisorComposer
            agents={agents}
            selectedThread={selectedThread}
            onSend={handleSendHuman}
          />
        </main>

        {showInspector && activeBoardId ? (
          <InspectorDrawer
            boardId={activeBoardId}
            target={inspectorTarget}
            claims={claims}
            onClose={() => setShowInspector(false)}
            onSelectTarget={handleInspect}
          />
        ) : null}
      </div>

      {activeBoardId ? (
        <ConnectModal
          boardId={activeBoardId}
          open={showConnect}
          onOpenChange={setShowConnect}
        />
      ) : null}
    </div>
  );
}
