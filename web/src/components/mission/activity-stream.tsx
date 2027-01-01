"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Pause,
  Play,
  Plug,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/atoms/Button";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { Switch } from "@/components/atoms/Switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ApprovalGate, Board, InspectorTarget, Message, Thread, ThreadStatus } from "@/types";
import { MessageCard } from "./message-card";

interface ActivityStreamProps {
  board: Board | null;
  threads: Thread[];
  selectedThread: Thread | null;
  messages: Message[];
  gates: ApprovalGate[];
  searchQuery: string;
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

const FILTER_OPTIONS = ["All", "Signal", "Attention"] as const;
type FilterOption = (typeof FILTER_OPTIONS)[number];

function CollapsedStatusGroup({
  messages,
  onInspect,
}: {
  messages: Message[];
  onInspect: (target: InspectorTarget) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const authors = Array.from(new Set(messages.map((m) => m.author_name)));
  const last = messages[messages.length - 1]!;

  return (
    <div className="overflow-hidden rounded-card bg-surface/75 shadow-hairline">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12px] text-ink-2 transition-colors hover:bg-hover hover:text-ink"
      >
        {expanded ? (
          <ChevronDown className="size-3.5 shrink-0 text-ink-3" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 text-ink-3" />
        )}
        <span className="font-medium text-ink">
          {messages.length} status update{messages.length > 1 ? "s" : ""}
        </span>
        <span className="truncate text-ink-3">
          {authors.join(", ")} — {last.summary}
        </span>
        <span className="ml-auto shrink-0 font-mono text-[11px] text-ink-3 tabular-nums">
          #{messages[0]!.seq}
          {messages.length > 1 ? `–${last.seq}` : ""}
        </span>
      </button>

      {expanded ? (
        <div className="divide-y divide-line border-t border-line bg-inset/60 px-3.5 py-1">
          {messages.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-3 py-1.5 text-[12px]">
              <div className="min-w-0 truncate">
                <span className="font-medium text-ink">{m.author_name}</span>
                <span className="mx-1.5 text-ink-3">·</span>
                <span className="text-ink-2">{m.summary}</span>
              </div>
              <button
                type="button"
                onClick={() => onInspect({ kind: "raw_ax", message: m })}
                className="shrink-0 font-mono text-[11px] text-ink-3 hover:text-accent-ink"
              >
                #{m.seq}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ActivityStream({
  board,
  threads,
  selectedThread,
  messages,
  gates,
  searchQuery,
  onInspect,
  onResolveGate,
  onUpdateThread,
  onOpenConnect,
}: ActivityStreamProps) {
  const [collapseNoise, setCollapseNoise] = useState(true);
  const [filter, setFilter] = useState<FilterOption>("All");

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

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      {/* Sub-header toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface/85 px-5 py-2.5">
        <div className="min-w-0">
          {selectedThread ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="truncate text-[14px] font-semibold tracking-[-0.015em] text-ink">
                {selectedThread.title}
              </h2>
              <Select
                value={selectedThread.status}
                onValueChange={(v) =>
                  void onUpdateThread(selectedThread.id, { status: v as ThreadStatus })
                }
              >
                <SelectTrigger className="h-7 w-[124px] rounded-full border-0 bg-inset px-2.5 text-[12px] shadow-hairline">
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
              <h2 className="text-[14px] font-semibold tracking-[-0.015em] text-ink">
                {searchQuery ? `Search: "${searchQuery}"` : "Activity stream"}
              </h2>
              <span className="font-mono text-[12px] text-ink-3 tabular-nums">
                {filteredMessages.length}
              </span>
            </div>
          )}
          {selectedThread?.goal ? (
            <p className="mt-0.5 truncate text-[12px] text-ink-3">{selectedThread.goal}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {selectedThread?.breaker_tripped ? (
            <Button
              variant="secondary"
              size="xs"
              onClick={() =>
                void onUpdateThread(selectedThread.id, { reset_breaker: true, status: "in_progress" })
              }
              className="text-red"
            >
              <RotateCcw className="size-3" />
              <span>Unblock</span>
            </Button>
          ) : null}

          {selectedThread ? (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => void onUpdateThread(selectedThread.id, { paused: !selectedThread.paused })}
            >
              {selectedThread.paused ? <Play className="size-3" /> : <Pause className="size-3" />}
              <span>{selectedThread.paused ? "Resume" : "Pause"}</span>
            </Button>
          ) : null}

          <SegmentedControl
            options={FILTER_OPTIONS}
            value={filter}
            onChange={setFilter}
            className="h-7 [&_button]:px-2.5 [&_button]:text-[12px]"
          />

          <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] text-ink-2">
            <span>Fold status</span>
            <Switch checked={collapseNoise} onChange={setCollapseNoise} label="Fold status noise" />
          </label>
        </div>
      </div>

      {/* Guardrail alerts */}
      {board?.paused ? (
        <div className="flex items-center gap-2 border-b border-line bg-orange-tint px-5 py-2 text-[12.5px] text-orange">
          <AlertTriangle className="size-3.5 shrink-0" />
          <span>
            Board paused ({board.pause_reason ?? "by supervisor"}). Connected agents receive{" "}
            <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink shadow-hairline">
              PAUSED_BY_HUMAN
            </code>{" "}
            on their next MCP call.
          </span>
        </div>
      ) : null}

      {selectedThread?.breaker_tripped ? (
        <div className="flex items-center justify-between gap-2 border-b border-line bg-red-tint px-5 py-2 text-[12.5px] text-red">
          <div className="flex items-center gap-2">
            <AlertTriangle className="size-3.5 shrink-0" />
            <span>
              Loop circuit breaker tripped: {selectedThread.breaker_reason ?? "Agent turn limit reached"}.
            </span>
          </div>
          <Button
            variant="secondary"
            size="xs"
            onClick={() =>
              void onUpdateThread(selectedThread.id, { reset_breaker: true, status: "in_progress" })
            }
          >
            Unblock
          </Button>
        </div>
      ) : null}

      {/* Scrollable semantic stream */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto max-w-4xl space-y-3 px-5 py-5">
          {streamItems.length === 0 ? (
            <div className="mx-auto mt-14 max-w-md rounded-window bg-surface p-8 text-center shadow-card">
              <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">
                {searchQuery ? "No matching activity" : "Waiting for agents"}
              </h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">
                {searchQuery
                  ? "Try a shorter keyword or clear your search filter."
                  : "Connect Claude Code, Codex, or Antigravity via MCP. Plans, handoffs, diffs, scope claims, and approval gates will stream here live."}
              </p>
              {!searchQuery ? (
                <div className="mt-5">
                  <Button variant="primary" size="md" onClick={onOpenConnect}>
                    <Plug className="size-3.5" />
                    <span>Connect your first agent</span>
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            streamItems.map((item) =>
              item.type === "status_group" ? (
                <CollapsedStatusGroup key={item.id} messages={item.messages} onInspect={onInspect} />
              ) : (
                <MessageCard
                  key={item.message.id}
                  message={item.message}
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
      </ScrollArea>
    </div>
  );
}
