"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api } from "@/api";
import { ActivityStream, type StreamFilter } from "@/components/mission/activity-stream";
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

const DRAWER_EASE = [0.32, 0.72, 0, 1] as const;

export function MissionControl() {
  const [boards, setBoards] = useState<Board[]>([]);
  const [activeBoardId, setActiveBoardId] = useState<string | null>(null);
  const [loadingBoard, setLoadingBoard] = useState(true);

  const [board, setBoard] = useState<Board | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [liveMessageIds, setLiveMessageIds] = useState<Set<string>>(() => new Set());
  const [claims, setClaims] = useState<ScopeClaim[]>([]);
  const [gates, setGates] = useState<ApprovalGate[]>([]);
  const [gitInfo, setGitInfo] = useState<GitInfo | null>(null);

  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [streamFilter, setStreamFilter] = useState<StreamFilter>("All");
  const [inspectorTarget, setInspectorTarget] = useState<InspectorTarget | null>({ kind: "claims" });
  const [showInspector, setShowInspector] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showConnect, setShowConnect] = useState(false);
  const [connected, setConnected] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Message[] | null>(null);

  const [composerMentionRequest, setComposerMentionRequest] = useState<{
    name: string;
    nonce: number;
  } | null>(null);

  const initialThreadParamRef = useRef<string | null>(null);

  // Initial board discovery (reads ?board= and ?thread= on client)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialBoard = params.get("board");
    initialThreadParamRef.current = params.get("thread");

    api
      .listBoards()
      .then(({ boards: list }) => {
        setBoards(list);
        if (list.length > 0) {
          const picked =
            initialBoard && list.some((b) => b.id === initialBoard) ? initialBoard : list[0]!.id;
          setActiveBoardId(picked);
        } else {
          setLoadingBoard(false);
        }
      })
      .catch(() => {
        setConnected(false);
        setLoadingBoard(false);
      });
  }, []);

  // Global keyboard shortcut: Cmd/Ctrl + . toggles inspector; Escape closes mobile sheet
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ".") {
        e.preventDefault();
        setShowInspector((v) => !v);
      } else if (e.key === "Escape" && mobileSidebarOpen) {
        setMobileSidebarOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileSidebarOpen]);

  // Sync selected thread to URL without adding browser history noise
  useEffect(() => {
    if (!activeBoardId) return;
    const url = new URL(window.location.href);
    url.searchParams.set("board", activeBoardId);
    if (selectedThreadId) url.searchParams.set("thread", selectedThreadId);
    else url.searchParams.delete("thread");
    window.history.replaceState({}, "", url.toString());
  }, [activeBoardId, selectedThreadId]);

  // Load snapshot + Git info + live SSE stream when board changes
  useEffect(() => {
    if (!activeBoardId) return;
    let cancelled = false;
    setLoadingBoard(true);
    setLiveMessageIds(new Set());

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
        setLoadingBoard(false);

        // Restore deep-linked thread once per initial page load
        const requestedThread = initialThreadParamRef.current;
        if (requestedThread) {
          initialThreadParamRef.current = null;
          if (snap.threads.some((t) => t.id === requestedThread)) {
            setSelectedThreadId(requestedThread);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setConnected(false);
          setLoadingBoard(false);
        }
      });

    const sse = new EventSource(`/api/boards/${encodeURIComponent(activeBoardId)}/events`);
    sse.addEventListener("connected", () => setConnected(true));
    sse.onerror = () => setConnected(false);

    sse.addEventListener("message", (ev) => {
      const parsed = JSON.parse((ev as MessageEvent).data) as { message: Message };
      setMessages((prev) => {
        if (prev.some((m) => m.id === parsed.message.id)) return prev;
        setLiveMessageIds((ids) => {
          const next = new Set(ids);
          next.add(parsed.message.id);
          return next;
        });
        return [...prev, parsed.message];
      });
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

  const handleFocusAttention = useCallback(() => {
    setSelectedThreadId(null);
    setStreamFilter("Attention");
  }, []);

  const handleMentionAgent = useCallback((agentName: string) => {
    setComposerMentionRequest({ name: agentName.toLowerCase(), nonce: Date.now() });
    setMobileSidebarOpen(false);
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
      setMobileSidebarOpen(false);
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

  const sidebarProps = {
    agents,
    threads,
    claims,
    totalMessagesCount: messages.length,
    loopThreshold: board?.loop_threshold ?? 12,
    selectedThreadId,
    onSelectThread: (id: string | null) => {
      setSelectedThreadId(id);
      setMobileSidebarOpen(false);
    },
    onToggleAgentPause: (a: Agent) => void handleToggleAgentPause(a),
    onMentionAgent: handleMentionAgent,
    onCreateThread: handleCreateThread,
    onOpenClaims: () => {
      handleInspect({ kind: "claims" });
      setMobileSidebarOpen(false);
    },
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-page text-ink">
      <TopBar
        boards={boards}
        activeBoard={board}
        gitInfo={gitInfo}
        connected={connected}
        pendingGatesCount={pendingGatesCount}
        trippedBreakersCount={trippedBreakersCount}
        claimsCount={claims.length}
        showInspector={showInspector}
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
        onToggleInspector={() => setShowInspector((v) => !v)}
        onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        onFocusAttention={handleFocusAttention}
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Docked Left Rail (desktop lg+) */}
        <div className="hidden lg:flex">
          <Sidebar {...sidebarProps} />
        </div>

        {/* Slide-over Left Rail (tablet / mobile <lg) */}
        <AnimatePresence>
          {mobileSidebarOpen ? (
            <div className="fixed inset-0 z-40 flex lg:hidden">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: DRAWER_EASE }}
                onClick={() => setMobileSidebarOpen(false)}
                className="fixed inset-0 bg-ink/25 backdrop-blur-[2px] dark:bg-black/55"
                aria-hidden="true"
              />
              <motion.div
                initial={{ x: "-100%" }}
                animate={{ x: 0 }}
                exit={{ x: "-100%" }}
                transition={{ duration: 0.24, ease: DRAWER_EASE }}
                className="relative z-10 flex h-full max-w-[85vw] shadow-overlay"
              >
                <Sidebar {...sidebarProps} onCloseMobile={() => setMobileSidebarOpen(false)} />
              </motion.div>
            </div>
          ) : null}
        </AnimatePresence>

        {/* Center Semantic Stream + Composer */}
        <main id="main-stream" className="flex min-w-0 flex-1 flex-col">
          <ActivityStream
            board={board}
            threads={threads}
            selectedThread={selectedThread}
            messages={searchResults ?? messages}
            liveMessageIds={liveMessageIds}
            gates={gates}
            loading={loadingBoard}
            filter={streamFilter}
            onFilterChange={setStreamFilter}
            searchQuery={searchQuery}
            onClearSearch={() => setSearchQuery("")}
            onInspect={handleInspect}
            onResolveGate={handleResolveGate}
            onUpdateThread={handleUpdateThread}
            onOpenConnect={() => setShowConnect(true)}
          />

          <SupervisorComposer
            agents={agents}
            selectedThread={selectedThread}
            mentionRequest={composerMentionRequest}
            onClearThread={() => setSelectedThreadId(null)}
            onSend={handleSendHuman}
          />
        </main>

        {/* Right Inspector — docked on xl+, overlay sheet on <xl */}
        <AnimatePresence initial={false}>
          {showInspector && activeBoardId ? (
            <>
              <motion.div
                key="inspector-scrim"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: DRAWER_EASE }}
                onClick={() => setShowInspector(false)}
                className="fixed inset-0 z-30 bg-ink/20 backdrop-blur-[2px] dark:bg-black/45 xl:hidden"
                aria-hidden="true"
              />
              <motion.div
                key="inspector-panel"
                initial={{ x: 24, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: 24, opacity: 0 }}
                transition={{ duration: 0.2, ease: DRAWER_EASE }}
                className="fixed inset-y-0 right-0 z-40 flex max-w-[92vw] shadow-overlay xl:static xl:z-auto xl:max-w-none xl:shadow-none"
              >
                <InspectorDrawer
                  boardId={activeBoardId}
                  target={inspectorTarget}
                  claims={claims}
                  onClose={() => setShowInspector(false)}
                  onSelectTarget={handleInspect}
                />
              </motion.div>
            </>
          ) : null}
        </AnimatePresence>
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
