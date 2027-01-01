"use client";

import { useState } from "react";
import {
  AlertTriangle,
  FolderLock,
  GitBranch,
  Pause,
  Play,
  Plus,
} from "lucide-react";
import { Button } from "@/components/atoms/Button";
import { Monogram } from "@/components/atoms/EntityChip";
import { Shimmer } from "@/components/atoms/Shimmer";
import { ValuePill } from "@/components/atoms/ValuePill";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import type { Agent, ScopeClaim, Thread, ThreadStatus } from "@/types";

interface SidebarProps {
  agents: Agent[];
  threads: Thread[];
  claims: ScopeClaim[];
  selectedThreadId: string | null;
  onSelectThread: (threadId: string | null) => void;
  onToggleAgentPause: (agent: Agent) => void;
  onCreateThread: (input: { title: string; goal: string; branch?: string }) => Promise<void>;
  onOpenClaims: () => void;
}

const AGENT_COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4"];

function colorForName(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return AGENT_COLORS[Math.abs(h) % AGENT_COLORS.length]!;
}

const AGENT_STATUS_DOT: Record<Agent["status"], string> = {
  working: "bg-green",
  waiting: "bg-orange",
  blocked: "bg-red",
  paused: "bg-orange",
  offline: "bg-ink-3",
};

const THREAD_STATUS_PILL: Record<
  ThreadStatus,
  { label: string; tone: "neutral" | "accent" | "orange" | "red" | "green" }
> = {
  open: { label: "Open", tone: "neutral" },
  in_progress: { label: "Active", tone: "accent" },
  needs_review: { label: "Review", tone: "orange" },
  blocked: { label: "Blocked", tone: "red" },
  done: { label: "Done", tone: "green" },
};

export function Sidebar({
  agents,
  threads,
  claims,
  selectedThreadId,
  onSelectThread,
  onToggleAgentPause,
  onCreateThread,
  onOpenClaims,
}: SidebarProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [branch, setBranch] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const claimsByAgent = new Map<string, ScopeClaim[]>();
  for (const c of claims) {
    if (!c.active) continue;
    const list = claimsByAgent.get(c.agent_id) ?? [];
    list.push(c);
    claimsByAgent.set(c.agent_id, list);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      await onCreateThread({
        title: title.trim(),
        goal: goal.trim() || title.trim(),
        branch: branch.trim() || undefined,
      });
      setTitle("");
      setGoal("");
      setBranch("");
      setDialogOpen(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <aside className="flex w-[280px] shrink-0 flex-col border-r border-line bg-page">
      {/* Agents Roster */}
      <div className="border-b border-line p-3.5">
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <h2 className="text-[12px] font-medium text-ink-2">Agents</h2>
            <span className="font-mono text-[11px] text-ink-3 tabular-nums">{agents.length}</span>
          </div>
          {claims.length > 0 ? (
            <Button variant="quiet" size="xs" onClick={onOpenClaims} className="h-6 px-2">
              <FolderLock className="size-3 text-orange" />
              <span className="text-[11px]">{claims.length}</span>
            </Button>
          ) : null}
        </div>

        {agents.length === 0 ? (
          <div className="rounded-card bg-surface p-3 text-[12px] leading-relaxed text-ink-2 shadow-hairline">
            No agents joined yet. Click <span className="font-medium text-ink">Connect</span> to attach Claude Code, Codex, or Antigravity via MCP.
          </div>
        ) : (
          <div className="max-h-56 space-y-2 overflow-y-auto pr-0.5">
            {agents.map((agent) => {
              const agentClaims = claimsByAgent.get(agent.id) ?? [];
              return (
                <div
                  key={agent.id}
                  className="group rounded-card bg-surface p-2.5 shadow-card transition-shadow duration-150 hover:shadow-raised"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="relative">
                        <Monogram color={colorForName(agent.name)} className="size-6 text-[11px]">
                          {agent.name.charAt(0).toUpperCase()}
                        </Monogram>
                        <span
                          className={cn(
                            "absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-surface",
                            AGENT_STATUS_DOT[agent.status]
                          )}
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-medium text-ink">
                            {agent.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-ink-3">
                          <span>{agent.role}</span>
                          <span>·</span>
                          <span className="truncate">{agent.harness}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {agent.status === "working" ? (
                        <Shimmer className="text-[11px] font-medium">working</Shimmer>
                      ) : (
                        <span className="font-mono text-[10.5px] text-ink-3">{agent.status}</span>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleAgentPause(agent)}
                        title={agent.paused ? "Resume agent" : "Pause agent"}
                        className={cn(
                          "rounded-full p-1 text-ink-3 transition-opacity hover:bg-hover hover:text-ink",
                          !agent.paused && "opacity-0 group-hover:opacity-100"
                        )}
                      >
                        {agent.paused ? (
                          <Play className="size-3 text-orange" />
                        ) : (
                          <Pause className="size-3" />
                        )}
                      </button>
                    </div>
                  </div>

                  {agent.branch || agentClaims.length > 0 ? (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-1.5">
                      {agent.branch ? (
                        <span className="inline-flex max-w-full items-center gap-1 font-mono text-[10.5px] text-ink-3">
                          <GitBranch className="size-2.5 shrink-0" />
                          <span className="truncate">{agent.branch}</span>
                        </span>
                      ) : null}
                      {agentClaims.length > 0 ? (
                        <button
                          type="button"
                          onClick={onOpenClaims}
                          className="ml-auto inline-flex items-center"
                        >
                          <ValuePill tone="orange" className="text-[10.5px]">
                            {agentClaims.reduce((n, c) => n + c.paths.length, 0)} files
                          </ValuePill>
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Task Threads */}
      <div className="flex min-h-0 flex-1 flex-col p-3.5">
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <h2 className="text-[12px] font-medium text-ink-2">Threads</h2>
            <span className="font-mono text-[11px] text-ink-3 tabular-nums">{threads.length}</span>
          </div>

          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button variant="quiet" size="xs" className="h-6 px-2">
                <Plus className="size-3" />
                <span>New</span>
              </Button>
            </DialogTrigger>
            <DialogContent className="rounded-window bg-surface shadow-overlay sm:max-w-md">
              <form onSubmit={handleSubmit}>
                <DialogHeader>
                  <DialogTitle className="text-[15px] font-semibold text-ink">
                    Create task thread
                  </DialogTitle>
                  <DialogDescription className="text-[13px] text-ink-2">
                    Scope agent plans, handoffs, diffs, and approval gates to a workstream.
                  </DialogDescription>
                </DialogHeader>
                <div className="my-4 space-y-3">
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Title (e.g. Implement OAuth PKCE flow)"
                    required
                    className="h-9 w-full rounded-control bg-inset px-3 text-[13px] text-ink placeholder:text-ink-3 shadow-hairline outline-none focus:bg-surface focus:ring-2 focus:ring-accent/30"
                  />
                  <textarea
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                    placeholder="Goal and definition of done"
                    rows={3}
                    className="w-full resize-none rounded-control bg-inset p-3 text-[13px] text-ink placeholder:text-ink-3 shadow-hairline outline-none focus:bg-surface focus:ring-2 focus:ring-accent/30"
                  />
                  <input
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    placeholder="Git branch (optional)"
                    className="h-9 w-full rounded-control bg-inset px-3 font-mono text-[12px] text-ink placeholder:text-ink-3 shadow-hairline outline-none focus:bg-surface focus:ring-2 focus:ring-accent/30"
                  />
                </div>
                <DialogFooter className="gap-2">
                  <Button type="button" variant="quiet" size="sm" onClick={() => setDialogOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" size="sm" disabled={submitting}>
                    Create thread
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <ScrollArea className="-mx-1 flex-1 px-1">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => onSelectThread(null)}
              className={cn(
                "flex w-full items-center justify-between rounded-control px-3 py-2 text-left text-[13px] transition-all duration-150",
                selectedThreadId === null
                  ? "bg-surface font-medium text-ink shadow-card"
                  : "text-ink-2 hover:bg-hover hover:text-ink"
              )}
            >
              <span>All activity</span>
            </button>

            {threads.map((thread) => {
              const selected = selectedThreadId === thread.id;
              const pill = THREAD_STATUS_PILL[thread.status];
              return (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => onSelectThread(thread.id)}
                  className={cn(
                    "block w-full rounded-card p-2.5 text-left transition-all duration-150",
                    selected
                      ? "bg-surface text-ink shadow-card"
                      : "text-ink-2 hover:bg-hover hover:text-ink"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-2 text-[13px] font-medium leading-snug text-ink">
                      {thread.title}
                    </span>
                    <ValuePill tone={pill.tone} className="shrink-0 text-[10.5px]">
                      {pill.label}
                    </ValuePill>
                  </div>

                  <div className="mt-1.5 flex items-center gap-2 font-mono text-[10.5px] text-ink-3">
                    <span>{thread.id}</span>
                    {thread.branch ? <span className="truncate">{thread.branch}</span> : null}
                    {thread.breaker_tripped ? (
                      <span className="ml-auto inline-flex items-center gap-1 text-red">
                        <AlertTriangle className="size-3" />
                        breaker
                      </span>
                    ) : thread.paused ? (
                      <span className="ml-auto text-orange">paused</span>
                    ) : (
                      <span className="ml-auto tabular-nums">{thread.consecutive_agent_turns}t</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </ScrollArea>
      </div>
    </aside>
  );
}
