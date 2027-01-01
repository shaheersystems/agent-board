"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  ArrowDown,
  ChevronRight,
  Pause,
  Play,
  Plug,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/atoms/Button";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { Switch } from "@/components/atoms/Switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { ApprovalGate, Board, InspectorTarget, Message, Thread, ThreadStatus } from "@/types";
import { MessageCard } from "./message-card";

export const FILTER_OPTIONS = ["All", "Signal", "Attention"] as const;
export type StreamFilter = (typeof FILTER_OPTIONS)[number];

interface ActivityStreamProps {
  board: Board | null;
  threads: Thread[];
  selectedThread: Thread | null;
  messages: Message[];
  liveMessageIds: Set<string>;
  gates: ApprovalGate[];
  loading: boolean;
  filter: StreamFilter;
  onFilterChange: (next: StreamFilter) => void;
  searchQuery: string;
  onClearSearch: () => void;
  onInspect: (target: InspectorTarget) => void;
  onResolveGate: (gateId: string, decision: "approved" | "rejected", note?: string) => Promise<void>;
  onUpdateThread: (
    threadId: string,
    patch: { status?: ThreadStatus; paused?: boolean; reset_breaker?: boolean }
  ) => Promise<void>;
  onOpenConnect: () => void;
}

type StreamItem =
  | { type: "message"; message: Message }
  | { type: "status_group"; id: string; messages: Message[] };

function CollapsedStatusGroup({
  messages,
  onInspect,
}: {
  messages: Message[];
  onInspect: (target: InspectorTarget) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();
  const authors = Array.from(new Set(messages.map((m) => m.author_name)));
  const last = messages[messages.length - 1]!;

  return (
    <div className="overflow-hidden rounded-card bg-surface/80 shadow-hairline">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={contentId}
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12px] text-ink-2 transition-colors duration-150 hover:bg-hover hover:text-ink"
      >
        <ChevronRight
          aria-hidden="true"
          className={cn(
            "size-3.5 shrink-0 text-ink-3 transition-transform duration-[180ms] ease-[cubic-bezier(0.23,1,0.32,1)]",
            expanded && "rotate-90"
          )}
        />
        <span className="shrink-0 font-medium text-ink tabular-nums">
          {messages.length} status update{messages.length > 1 ? "s" : ""}
        </span>
        <span className="min-w-0 truncate text-ink-3">
          {authors.join(", ")} — {last.summary}
        </span>
        <span className="ml-auto shrink-0 font-mono text-[11px] text-ink-3 tabular-nums">
          #{messages[0]!.seq}
          {messages.length > 1 ? `–${last.seq}` : ""}
        </span>
      </button>

      <div id={contentId} className="accordion-grid" data-open={expanded}>
        <div>
          <div className="divide-y divide-line border-t border-line bg-inset/60 px-3.5 py-1">
            {messages.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 py-1.5 text-[12px]"
              >
                <div className="min-w-0 truncate">
                  <span translate="no" className="font-medium text-ink">
                    {m.author_name}
                  </span>
                  <span aria-hidden="true" className="mx-1.5 text-ink-3">
                    /
                  </span>
                  <span className="text-ink-2">{m.summary}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onInspect({ kind: "raw_ax", message: m })}
                  aria-label={`Inspect raw AX payload for message #${m.seq}`}
                  className="shrink-0 font-mono text-[11px] text-ink-3 tabular-nums transition-colors duration-150 hover:text-accent-ink"
                >
                  #{m.seq}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function StreamSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading activity stream" className="space-y-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="rounded-card bg-surface px-4 py-3.5 shadow-card">
          <div className="flex items-center gap-2">
            <div className="h-5 w-16 rounded-full bg-inset" />
            <div className="h-5 w-24 rounded-full bg-inset" />
            <div className="ml-auto h-4 w-12 rounded bg-inset" />
          </div>
          <div className="mt-3 h-4 w-3/5 rounded bg-inset" />
          <div className="mt-2 h-3.5 w-4/5 rounded bg-inset/80" />
        </div>
      ))}
    </div>
  );
}

export function ActivityStream({
  board,
  threads,
  selectedThread,
  messages,
  liveMessageIds,
  gates,
  loading,
  filter,
  onFilterChange,
  searchQuery,
  onClearSearch,
  onInspect,
  onResolveGate,
  onUpdateThread,
  onOpenConnect,
}: ActivityStreamProps) {
  const [collapseNoise, setCollapseNoise] = useState(true);
  const [unreadBelow, setUnreadBelow] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const prevMessageCountRef = useRef(0);

  const threadTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of threads) map.set(t.id, t.title);
    return map;
  }, [threads]);

  const gateMap = useMemo(() => {
    const map = new Map<string, ApprovalGate>();
    for (const g of gates) map.set(g.id, g);
    return map;
  }, [gates]);

  const filteredMessages = useMemo(() => {
    return messages.filter((m) => {
      if (selectedThread && m.thread_id !== selectedThread.id) return false;
      if (filter === "Signal") return m.kind !== "status";
      if (filter === "Attention") {
        return (
          m.kind === "approval_gate" ||
          m.kind === "blocker" ||
          m.kind === "directive" ||
          m.priority === "urgent"
        );
      }
      return true;
    });
  }, [messages, selectedThread, filter]);

  const streamItems = useMemo<StreamItem[]>(() => {
    if (!collapseNoise) {
      return filteredMessages.map((m) => ({ type: "message", message: m }));
    }
    const items: StreamItem[] = [];
    let statusBuffer: Message[] = [];

    const flush = () => {
      if (statusBuffer.length > 0) {
        items.push({
          type: "status_group",
          id: `grp_${statusBuffer[0]!.seq}_${statusBuffer[statusBuffer.length - 1]!.seq}`,
          messages: statusBuffer,
        });
        statusBuffer = [];
      }
    };

    for (const msg of filteredMessages) {
      if (msg.kind === "status" && msg.author_type === "agent") {
        statusBuffer.push(msg);
      } else {
        flush();
        items.push({ type: "message", message: msg });
      }
    }
    flush();
    return items;
  }, [filteredMessages, collapseNoise]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distanceFromBottom < 96;
    isNearBottomRef.current = near;
    if (near && unreadBelow > 0) setUnreadBelow(0);
  }, [unreadBelow]);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    setUnreadBelow(0);
    isNearBottomRef.current = true;
  }, []);

  // Track new live messages: stick to bottom if already there, otherwise show jump pill
  useEffect(() => {
    const el = scrollRef.current;
    const count = filteredMessages.length;
    const delta = count - prevMessageCountRef.current;
    prevMessageCountRef.current = count;

    if (!el || delta <= 0) return;

    const latest = filteredMessages[count - 1];
    const isLiveArrival = latest ? liveMessageIds.has(latest.id) : false;

    if (!isLiveArrival) {
      // Initial load or thread switch: land cleanly without smooth-scroll lag
      el.scrollTop = el.scrollHeight;
      setUnreadBelow(0);
      isNearBottomRef.current = true;
      return;
    }

    if (isNearBottomRef.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    } else {
      setUnreadBelow((n) => n + delta);
    }
  }, [filteredMessages, liveMessageIds]);

  // Reset unread indicator on context change
  useEffect(() => {
    setUnreadBelow(0);
  }, [selectedThread?.id, filter, searchQuery]);

  const hasRawMessages = messages.length > 0;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-canvas">
      {/* Sub-header toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line bg-surface/90 px-4 py-2.5 sm:px-5">
        <div className="min-w-0">
          {selectedThread ? (
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-[14px] font-semibold tracking-[-0.015em] text-ink">
                {selectedThread.title}
              </h1>
              <Select
                value={selectedThread.status}
                onValueChange={(v) =>
                  void onUpdateThread(selectedThread.id, { status: v as ThreadStatus })
                }
              >
                <SelectTrigger
                  aria-label="Thread status"
                  className="h-7 w-[124px] rounded-full border-0 bg-inset px-2.5 text-[12px] shadow-hairline"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-card bg-surface shadow-overlay">
                  <SelectItem value="open">Open</SelectItem>
                  <SelectItem value="in_progress">In progress</SelectItem>
                  <SelectItem value="needs_review">Needs review</SelectItem>
                  <SelectItem value="blocked">Blocked</SelectItem>
                  <SelectItem value="done">Done</SelectItem>
                </SelectContent>
              </Select>
              <span className="font-mono text-[11px] text-ink-3 tabular-nums">
                {selectedThread.consecutive_agent_turns}/{board?.loop_threshold ?? 12} turns
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <h1 className="text-[14px] font-semibold tracking-[-0.015em] text-ink">
                {searchQuery ? `Search: “${searchQuery}”` : "Activity stream"}
              </h1>
              <span className="font-mono text-[12px] text-ink-3 tabular-nums">
                {filteredMessages.length}
              </span>
            </div>
          )}
          {selectedThread?.goal ? (
            <p className="mt-0.5 truncate text-[12px] text-ink-3">{selectedThread.goal}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedThread?.breaker_tripped ? (
            <Button
              variant="secondary"
              size="xs"
              onClick={() =>
                void onUpdateThread(selectedThread.id, {
                  reset_breaker: true,
                  status: "in_progress",
                })
              }
              className="text-red"
            >
              <RotateCcw className="size-3" aria-hidden="true" />
              <span>Unblock</span>
            </Button>
          ) : null}

          {selectedThread ? (
            <Button
              variant="secondary"
              size="xs"
              onClick={() =>
                void onUpdateThread(selectedThread.id, { paused: !selectedThread.paused })
              }
            >
              {selectedThread.paused ? (
                <Play className="size-3" aria-hidden="true" />
              ) : (
                <Pause className="size-3" aria-hidden="true" />
              )}
              <span>{selectedThread.paused ? "Resume" : "Pause"}</span>
            </Button>
          ) : null}

          <SegmentedControl
            label="Filter activity stream"
            options={FILTER_OPTIONS}
            value={filter}
            onChange={onFilterChange}
            className="h-7 [&_button]:px-2.5 [&_button]:text-[12px]"
          />

          <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] text-ink-2">
            <span>Fold status</span>
            <Switch
              checked={collapseNoise}
              onChange={setCollapseNoise}
              label="Fold status noise"
            />
          </label>
        </div>
      </div>

      {/* Guardrail alerts */}
      {board?.paused ? (
        <div
          role="alert"
          className="flex items-center gap-2 border-b border-line bg-orange-tint px-4 py-2 text-[12.5px] text-orange sm:px-5"
        >
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>
            Board paused ({board.pause_reason ?? "by supervisor"}). Connected agents receive{" "}
            <code
              translate="no"
              className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink shadow-hairline"
            >
              PAUSED_BY_HUMAN
            </code>{" "}
            on their next MCP call.
          </span>
        </div>
      ) : null}

      {selectedThread?.breaker_tripped ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b border-line bg-red-tint px-4 py-2 text-[12.5px] text-red sm:px-5"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              Loop circuit breaker tripped:{" "}
              {selectedThread.breaker_reason ?? "Agent turn limit reached"}.
            </span>
          </div>
          <Button
            variant="secondary"
            size="xs"
            onClick={() =>
              void onUpdateThread(selectedThread.id, {
                reset_breaker: true,
                status: "in_progress",
              })
            }
          >
            Unblock
          </Button>
        </div>
      ) : null}

      {/* Scrollable semantic stream */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <div className="mx-auto max-w-4xl space-y-2.5 px-4 py-5 sm:px-5">
          {loading ? (
            <StreamSkeleton />
          ) : streamItems.length === 0 ? (
            <div className="mx-auto mt-12 max-w-md rounded-window bg-surface p-7 text-center shadow-card">
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">
                {searchQuery
                  ? "No matching activity"
                  : filter !== "All" && hasRawMessages
                    ? filter === "Attention"
                      ? "Nothing needs attention"
                      : "No high-signal messages yet"
                    : "Waiting for agents"}
              </h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">
                {searchQuery
                  ? "No messages matched your query. Try a broader term or clear the search filter."
                  : filter !== "All" && hasRawMessages
                    ? filter === "Attention"
                      ? "There are no pending approval gates, blockers, or urgent directives right now."
                      : "Only routine status updates exist in this view so far."
                    : "Connect Claude Code, Codex, or Antigravity via MCP. Plans, handoffs, diffs, scope claims, and approval gates stream here live."}
              </p>
              <div className="mt-5 flex justify-center gap-2">
                {searchQuery ? (
                  <Button variant="secondary" size="sm" onClick={onClearSearch}>
                    Clear search
                  </Button>
                ) : filter !== "All" && hasRawMessages ? (
                  <Button variant="secondary" size="sm" onClick={() => onFilterChange("All")}>
                    Show all activity
                  </Button>
                ) : (
                  <Button variant="primary" size="md" onClick={onOpenConnect}>
                    <Plug className="size-3.5" aria-hidden="true" />
                    <span>Connect your first agent</span>
                  </Button>
                )}
              </div>
            </div>
          ) : (
            streamItems.map((item) =>
              item.type === "status_group" ? (
                <CollapsedStatusGroup
                  key={item.id}
                  messages={item.messages}
                  onInspect={onInspect}
                />
              ) : (
                <MessageCard
                  key={item.message.id}
                  message={item.message}
                  isLive={liveMessageIds.has(item.message.id)}
                  threadTitle={
                    !selectedThread && item.message.thread_id
                      ? threadTitleMap.get(item.message.thread_id)
                      : undefined
                  }
                  gate={item.message.gate_id ? gateMap.get(item.message.gate_id) : undefined}
                  onInspect={onInspect}
                  onResolveGate={onResolveGate}
                />
              )
            )
          )}
        </div>
      </div>

      {/* Floating jump-to-latest pill when live messages arrive while reading history */}
      <AnimatePresence>
        {unreadBelow > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.95 }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
            className="pointer-events-none absolute right-0 bottom-3 left-0 flex justify-center"
          >
            <button
              type="button"
              onClick={scrollToBottom}
              className="chrome-bar pointer-events-auto inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium text-ink shadow-raised transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-surface active:scale-[0.97]"
            >
              <ArrowDown className="size-3.5 text-accent-ink" aria-hidden="true" />
              <span className="tabular-nums">
                {unreadBelow} new {unreadBelow === 1 ? "message" : "messages"}
              </span>
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
