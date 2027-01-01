"use client";

import { useId, useState } from "react";
import {
  AlertTriangle,
  AtSign,
  FolderLock,
  GitBranch,
  Layers,
  Pause,
  Play,
  Plus,
  X,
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { Agent, ScopeClaim, Thread, ThreadStatus } from "@/types";

interface SidebarProps {
  agents: Agent[];
  threads: Thread[];
  claims: ScopeClaim[];
  totalMessagesCount: number;
  loopThreshold: number;
  selectedThreadId: string | null;
  onSelectThread: (threadId: string | null) => void;
  onToggleAgentPause: (agent: Agent) => void;
  onMentionAgent: (agentName: string) => void;
  onCreateThread: (input: { title: string; goal: string; branch?: string }) => Promise<void>;
  onOpenClaims: () => void;
  onCloseMobile?: () => void;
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
  totalMessagesCount,
  loopThreshold,
  selectedThreadId,
  onSelectThread,
  onToggleAgentPause,
  onMentionAgent,
  onCreateThread,
  onOpenClaims,
  onCloseMobile,
}: SidebarProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [branch, setBranch] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const titleId = useId();
  const goalId = useId();
  const branchId = useId();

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
    <aside
      aria-label="Workspace navigation"
      className="flex h-full w-[280px] shrink-0 flex-col border-r border-line bg-page"
    >
      {onCloseMobile ? (
        <div className="flex h-13 shrink-0 items-center justify-between border-b border-line bg-surface px-3.5 lg:hidden">
          <span className="text-[13px] font-semibold tracking-[-0.015em] text-ink">
            Workspace
          </span>
          <Button
            variant="quiet"
            size="xs"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="size-7 px-0"
          >
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      {/* Agents Roster */}
      <section aria-label="Connected agents" className="border-b border-line p-3.5">
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <h2 className="text-[12px] font-medium text-ink-2">Agents</h2>
            <span className="font-mono text-[11px] text-ink-3 tabular-nums">{agents.length}</span>
          </div>
          {claims.length > 0 ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="quiet" size="xs" onClick={onOpenClaims} className="h-6 px-2">
                  <FolderLock className="size-3 text-orange" aria-hidden="true" />
                  <span className="font-mono text-[11px] tabular-nums">{claims.length}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>View active file &amp; branch claims</TooltipContent>
            </Tooltip>
          ) : null}
        </div>

        {agents.length === 0 ? (
          <div className="rounded-card bg-surface p-3 text-[12px] leading-relaxed text-ink-2 shadow-hairline">
            No agents joined yet. Click <span className="font-medium text-ink">Connect</span> to
            attach Claude Code, Codex, or Antigravity via MCP.
          </div>
        ) : (
          <div className="max-h-60 space-y-2 overflow-y-auto overscroll-contain pr-0.5">
            {agents.map((agent) => {
              const agentClaims = claimsByAgent.get(agent.id) ?? [];
              const claimedFiles = agentClaims.reduce((n, c) => n + c.paths.length, 0);
              return (
                <div
                  key={agent.id}
                  className={cn(
                    "group rounded-card bg-surface p-2.5 shadow-card transition-[box-shadow,background-color] duration-150 hover:shadow-raised",
                    agent.paused && "bg-inset/70"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="relative shrink-0">
                        <Monogram color={colorForName(agent.name)} className="size-6 text-[11px]">
                          {agent.name.charAt(0).toUpperCase()}
                        </Monogram>
                        <span
                          aria-label={`Status: ${agent.status}`}
                          className={cn(
                            "absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-surface",
                            AGENT_STATUS_DOT[agent.status]
                          )}
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            translate="no"
                            className="truncate text-[13px] font-medium text-ink"
                          >
                            {agent.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 text-[11px] text-ink-3">
                          <span className="truncate">{agent.role}</span>
                          <span aria-hidden="true">/</span>
                          <span className="truncate" translate="no">
                            {agent.model ?? agent.harness}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      {agent.status === "working" ? (
                        <Shimmer className="mr-1 text-[11px] font-medium">working</Shimmer>
                      ) : (
                        <span className="mr-1 font-mono text-[10.5px] text-ink-3">
                          {agent.status}
                        </span>
                      )}

                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            onClick={() => onMentionAgent(agent.name)}
                            aria-label={`Route message to @${agent.name}`}
                            className="hover-reveal-action inline-flex size-6 items-center justify-center rounded-full text-ink-3 opacity-0 transition-[opacity,background-color,color,transform] duration-150 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-hover hover:text-ink active:scale-[0.94] focus-visible:opacity-100"
                          >
                            <AtSign className="size-3" aria-hidden="true" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>Route to @{agent.name}</TooltipContent>
                      </Tooltip>

                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            onClick={() => onToggleAgentPause(agent)}
                            aria-label={
                              agent.paused ? `Resume ${agent.name}` : `Pause ${agent.name}`
                            }
                            className={cn(
                              "hover-reveal-action inline-flex size-6 items-center justify-center rounded-full text-ink-3 transition-[opacity,background-color,color,transform] duration-150 hover:bg-hover hover:text-ink active:scale-[0.94] focus-visible:opacity-100",
                              !agent.paused &&
                                "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                            )}
                          >
                            {agent.paused ? (
                              <Play className="size-3 text-orange" aria-hidden="true" />
                            ) : (
                              <Pause className="size-3" aria-hidden="true" />
                            )}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {agent.paused ? "Resume agent" : "Pause agent"}
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </div>

                  {agent.branch || claimedFiles > 0 ? (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-1.5">
                      {agent.branch ? (
                        <span
                          translate="no"
                          className="inline-flex min-w-0 max-w-full items-center gap-1 font-mono text-[10.5px] text-ink-3"
                        >
                          <GitBranch className="size-2.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{agent.branch}</span>
                        </span>
                      ) : null}
                      {claimedFiles > 0 ? (
                        <button
                          type="button"
                          onClick={onOpenClaims}
                          className="ml-auto inline-flex items-center transition-transform duration-150 active:scale-[0.96]"
                        >
                          <ValuePill tone="orange" className="text-[10.5px] tabular-nums">
                            {claimedFiles} {claimedFiles === 1 ? "file" : "files"}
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
      </section>

      {/* Task Threads */}
      <section aria-label="Task threads" className="flex min-h-0 flex-1 flex-col p-3.5">
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <h2 className="text-[12px] font-medium text-ink-2">Threads</h2>
            <span className="font-mono text-[11px] text-ink-3 tabular-nums">{threads.length}</span>
          </div>

          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button variant="quiet" size="xs" className="h-6 px-2">
                <Plus className="size-3" aria-hidden="true" />
                <span>New</span>
              </Button>
            </DialogTrigger>
            <DialogContent className="rounded-window bg-surface shadow-overlay sm:max-w-md">
              <form onSubmit={handleSubmit}>
                <DialogHeader className="pr-6">
                  <DialogTitle>Create Task Thread</DialogTitle>
                  <DialogDescription>
                    Scope agent plans, handoffs, diffs, and approval gates to a workstream.
                  </DialogDescription>
                </DialogHeader>
                <div className="my-4 space-y-3.5">
                  <div className="space-y-1.5">
                    <label
                      htmlFor={titleId}
                      className="block text-[12px] font-medium text-ink-2"
                    >
                      Title
                    </label>
                    <input
                      id={titleId}
                      name="thread-title"
                      autoComplete="off"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Implement OAuth PKCE flow…"
                      required
                      className="h-9 w-full rounded-control bg-inset px-3 text-[13px] text-ink placeholder:text-ink-3 shadow-hairline transition-[background-color,box-shadow] duration-150 outline-none focus:bg-surface focus:ring-2 focus:ring-accent/35"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor={goalId}
                      className="block text-[12px] font-medium text-ink-2"
                    >
                      Goal &amp; definition of done
                    </label>
                    <textarea
                      id={goalId}
                      name="thread-goal"
                      value={goal}
                      onChange={(e) => setGoal(e.target.value)}
                      placeholder="Describe acceptance criteria and constraints…"
                      rows={3}
                      className="w-full resize-none rounded-control bg-inset p-3 text-[13px] leading-relaxed text-ink placeholder:text-ink-3 shadow-hairline transition-[background-color,box-shadow] duration-150 outline-none focus:bg-surface focus:ring-2 focus:ring-accent/35"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor={branchId}
                      className="block text-[12px] font-medium text-ink-2"
                    >
                      Git branch <span className="font-normal text-ink-3">(optional)</span>
                    </label>
                    <input
                      id={branchId}
                      name="thread-branch"
                      autoComplete="off"
                      spellCheck={false}
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder="feat/oauth-pkce…"
                      className="h-9 w-full rounded-control bg-inset px-3 font-mono text-[12px] text-ink placeholder:text-ink-3 shadow-hairline transition-[background-color,box-shadow] duration-150 outline-none focus:bg-surface focus:ring-2 focus:ring-accent/35"
                    />
                  </div>
                </div>
                <DialogFooter className="gap-2">
                  <Button
                    type="button"
                    variant="quiet"
                    size="sm"
                    onClick={() => setDialogOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" size="sm" disabled={submitting}>
                    {submitting ? "Creating…" : "Create thread"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <ScrollArea className="-mx-1 flex-1 overscroll-contain px-1">
          <div className="space-y-1.5 pb-2">
            <button
              type="button"
              onClick={() => onSelectThread(null)}
              aria-current={selectedThreadId === null ? "page" : undefined}
              className={cn(
                "relative flex w-full items-center justify-between rounded-control px-3 py-2 text-left text-[13px] transition-[background-color,color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.985]",
                selectedThreadId === null
                  ? "bg-surface font-medium text-ink shadow-card"
                  : "text-ink-2 hover:bg-hover hover:text-ink"
              )}
            >
              <span className="inline-flex items-center gap-2">
                <Layers className="size-3.5 text-ink-3" aria-hidden="true" />
                <span>All activity</span>
              </span>
              <span className="font-mono text-[11px] text-ink-3 tabular-nums">
                {totalMessagesCount}
              </span>
            </button>

            {threads.map((thread) => {
              const selected = selectedThreadId === thread.id;
              const pill = THREAD_STATUS_PILL[thread.status];
              const turnRatio = loopThreshold > 0 ? thread.consecutive_agent_turns / loopThreshold : 0;
              return (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => onSelectThread(thread.id)}
                  aria-current={selected ? "page" : undefined}
                  className={cn(
                    "block w-full rounded-card p-2.5 text-left transition-[background-color,color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.985]",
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
                    <span translate="no" className="shrink-0">
                      {thread.id}
                    </span>
                    {thread.branch ? (
                      <span translate="no" className="truncate">
                        {thread.branch}
                      </span>
                    ) : null}
                    {thread.breaker_tripped ? (
                      <span className="ml-auto inline-flex shrink-0 items-center gap-1 font-medium text-red">
                        <AlertTriangle className="size-3" aria-hidden="true" />
                        <span>breaker</span>
                      </span>
                    ) : thread.paused ? (
                      <span className="ml-auto shrink-0 font-medium text-orange">paused</span>
                    ) : (
                      <span
                        className={cn(
                          "ml-auto shrink-0 tabular-nums",
                          turnRatio >= 0.75 ? "font-medium text-orange" : "text-ink-3"
                        )}
                      >
                        {thread.consecutive_agent_turns}/{loopThreshold}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </ScrollArea>
      </section>
    </aside>
  );
}
