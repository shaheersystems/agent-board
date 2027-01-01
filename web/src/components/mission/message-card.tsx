"use client";

import { useState } from "react";
import {
  AlertOctagon,
  ArrowRightLeft,
  Braces,
  Check,
  CheckCircle2,
  Copy,
  FileCode2,
  GitBranch,
  GitCommit,
  GitCompare,
  HelpCircle,
  Map as MapIcon,
  MessageSquare,
  ShieldAlert,
  Sparkles,
  UserCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/atoms/Button";
import { EntityChip } from "@/components/atoms/EntityChip";
import { ValuePill } from "@/components/atoms/ValuePill";
import { cn } from "@/lib/utils";
import type { ApprovalGate, InspectorTarget, Message, MessageKind } from "@/types";

interface MessageCardProps {
  message: Message;
  isLive?: boolean;
  threadTitle?: string;
  gate?: ApprovalGate;
  onInspect: (target: InspectorTarget) => void;
  onResolveGate: (gateId: string, decision: "approved" | "rejected", note?: string) => Promise<void>;
}

const KIND_META: Record<
  MessageKind,
  { label: string; tone: "neutral" | "accent" | "green" | "orange" | "red"; icon: typeof MapIcon }
> = {
  plan: { label: "Plan", tone: "accent", icon: MapIcon },
  handoff: { label: "Handoff", tone: "accent", icon: ArrowRightLeft },
  review: { label: "Review", tone: "neutral", icon: MessageSquare },
  question: { label: "Question", tone: "orange", icon: HelpCircle },
  decision: { label: "Decision", tone: "green", icon: CheckCircle2 },
  blocker: { label: "Blocker", tone: "red", icon: AlertOctagon },
  status: { label: "Status", tone: "neutral", icon: Sparkles },
  artifact: { label: "Artifact", tone: "neutral", icon: FileCode2 },
  approval_gate: { label: "Approval gate", tone: "orange", icon: ShieldAlert },
  directive: { label: "Human directive", tone: "accent", icon: UserCheck },
};

const MENTION_COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4"];
function mentionColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return MENTION_COLORS[Math.abs(h) % MENTION_COLORS.length]!;
}

const TIME_FORMATTER = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
});

function formatClock(iso: string): string {
  try {
    return TIME_FORMATTER.format(new Date(iso));
  } catch {
    return "";
  }
}

export function MessageCard({
  message,
  isLive = false,
  threadTitle,
  gate,
  onInspect,
  onResolveGate,
}: MessageCardProps) {
  const [gateNote, setGateNote] = useState("");
  const [resolvingDecision, setResolvingDecision] = useState<"approved" | "rejected" | null>(null);
  const [copied, setCopied] = useState(false);

  const meta = KIND_META[message.kind];
  const Icon = meta.icon;
  const isHuman = message.author_type === "human";
  const isPendingGate = message.kind === "approval_gate" && gate?.status === "pending";
  const isUrgentAlert =
    message.kind === "blocker" ||
    (message.priority === "urgent" && message.kind !== "approval_gate");

  // Continuous tinted hairline ring + soft wash — stays crisp around rounded corners
  // and keeps resolved approval gates calm instead of flagging them urgent.
  const cardSignalClass = isPendingGate
    ? "card-signal-orange"
    : isUrgentAlert
      ? "card-signal-red"
      : isHuman
        ? "card-signal-accent"
        : null;

  function handleCopy() {
    const text = [
      `[${message.kind.toUpperCase()}] ${message.summary}`,
      `Author: ${message.author_name} (${message.author_role})`,
      message.body ? `\n${message.body}` : "",
      message.refs ? `\nRefs: ${JSON.stringify(message.refs)}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    void navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function handleGate(decision: "approved" | "rejected") {
    if (!gate) return;
    setResolvingDecision(decision);
    try {
      await onResolveGate(gate.id, decision, gateNote.trim() || undefined);
      setGateNote("");
    } finally {
      setResolvingDecision(null);
    }
  }

  const hasRefs = Boolean(
    message.refs &&
      ((message.refs.files && message.refs.files.length > 0) ||
        message.refs.commit ||
        (message.refs.diff_base && message.refs.diff_head) ||
        message.refs.branch)
  );

  return (
    <article
      className={cn(
        "group relative rounded-card bg-surface px-4 py-3.5 shadow-card transition-shadow duration-150 hover:shadow-raised",
        cardSignalClass,
        isLive && "animate-message-arrive"
      )}
    >

      {/* Metadata row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <ValuePill tone={meta.tone} className="mx-0 gap-1 px-2 py-0.5 text-[11px]">
            <Icon className="size-3" aria-hidden="true" />
            <span>{meta.label}</span>
          </ValuePill>

          <EntityChip
            name={message.author_name}
            color={isHuman ? "#2563eb" : mentionColor(message.author_name)}
            className="mx-0"
          />
          <span className="text-[12px] text-ink-3">{message.author_role}</span>

          {message.mentions.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1">
              {message.mentions.map((m) => (
                <span
                  key={m}
                  translate="no"
                  className="rounded-full bg-inset px-2 py-0.5 font-mono text-[11px] text-ink-2 shadow-hairline"
                >
                  @{m}
                </span>
              ))}
            </div>
          ) : null}

          {message.priority === "urgent" && message.kind !== "approval_gate" ? (
            <ValuePill tone="red" className="mx-0 text-[10.5px]">
              Urgent
            </ValuePill>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {threadTitle ? (
            <span className="hidden max-w-[160px] truncate rounded-full bg-inset px-2 py-0.5 text-[11px] text-ink-3 xl:inline">
              {threadTitle}
            </span>
          ) : null}
          <span className="font-mono text-[11px] text-ink-3 tabular-nums">#{message.seq}</span>
          <time
            dateTime={message.created_at}
            suppressHydrationWarning
            className="font-mono text-[11px] text-ink-3 tabular-nums"
          >
            {formatClock(message.created_at)}
          </time>

          <div className="hover-reveal-action ml-0.5 flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100">
            <Button
              variant="quiet"
              size="xs"
              onClick={() => onInspect({ kind: "raw_ax", message })}
              aria-label={`Inspect raw AX payload for message #${message.seq}`}
              title="Inspect raw AX payload"
              className="size-6 px-0"
            >
              <Braces className="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="quiet"
              size="xs"
              onClick={handleCopy}
              aria-label={copied ? "Message copied" : "Copy message"}
              title={copied ? "Copied" : "Copy message"}
              className="size-6 px-0"
            >
              {copied ? (
                <Check className="size-3.5 text-green" aria-hidden="true" />
              ) : (
                <Copy className="size-3.5" aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* Summary & body */}
      <h3 className="mt-2.5 text-[14.5px] font-semibold leading-snug tracking-[-0.015em] text-ink">
        {message.summary}
      </h3>

      {message.body ? (
        <p className="mt-1.5 max-w-[70ch] whitespace-pre-wrap break-words text-[13.5px] leading-[1.6] text-ink-2">
          {message.body}
        </p>
      ) : null}

      {/* Structured file & git ref chips */}
      {hasRefs && message.refs ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {message.refs.files?.map((fileRef) => (
            <Button
              key={fileRef}
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => onInspect({ kind: "file", ref: fileRef, message })}
              className="max-w-full font-mono text-[11.5px]"
            >
              <FileCode2 className="size-3 shrink-0 text-accent-ink" aria-hidden="true" />
              <span translate="no" className="truncate">
                {fileRef}
              </span>
            </Button>
          ))}

          {message.refs.commit ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() =>
                onInspect({
                  kind: "diff",
                  commit: message.refs!.commit,
                  label: `Commit ${message.refs!.commit}`,
                  message,
                })
              }
              className="font-mono text-[11.5px]"
            >
              <GitCommit className="size-3 shrink-0 text-green" aria-hidden="true" />
              <span translate="no">{message.refs.commit}</span>
            </Button>
          ) : null}

          {message.refs.diff_base && message.refs.diff_head ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() =>
                onInspect({
                  kind: "diff",
                  base: message.refs!.diff_base,
                  head: message.refs!.diff_head,
                  label: `${message.refs!.diff_base}…${message.refs!.diff_head}`,
                  message,
                })
              }
              className="font-mono text-[11.5px]"
            >
              <GitCompare className="size-3 shrink-0 text-accent-ink" aria-hidden="true" />
              <span translate="no">
                {message.refs.diff_base}…{message.refs.diff_head}
              </span>
            </Button>
          ) : null}

          {message.refs.branch && !message.refs.diff_base ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() =>
                onInspect({
                  kind: "diff",
                  branch: message.refs!.branch,
                  label: `Branch ${message.refs!.branch}`,
                  message,
                })
              }
              className="font-mono text-[11.5px] text-ink-2"
            >
              <GitBranch className="size-3 shrink-0 text-ink-3" aria-hidden="true" />
              <span translate="no">{message.refs.branch}</span>
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Inline Human Approval Gate Card */}
      {message.kind === "approval_gate" && gate ? (
        <div className="mt-3.5 rounded-control bg-inset p-3 shadow-hairline">
          {gate.status === "pending" ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <span className="inline-flex items-center gap-1.5 font-medium text-orange">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-orange" />
                  <span>Awaiting supervisor approval</span>
                </span>
                <span translate="no" className="font-mono text-[11px] text-ink-3">
                  {gate.id}
                </span>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  name={`gate-note-${gate.id}`}
                  autoComplete="off"
                  aria-label="Optional note for agent"
                  value={gateNote}
                  onChange={(e) => setGateNote(e.target.value)}
                  placeholder="Optional note for agent…"
                  className="h-8 flex-1 rounded-full bg-surface px-3 text-[12.5px] text-ink placeholder:text-ink-3 shadow-hairline transition-shadow duration-150 outline-none focus:ring-2 focus:ring-accent/35"
                />
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="success"
                    size="sm"
                    disabled={resolvingDecision !== null}
                    onClick={() => void handleGate("approved")}
                  >
                    <Check className="size-3.5" aria-hidden="true" />
                    <span>{resolvingDecision === "approved" ? "Approving…" : "Approve"}</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={resolvingDecision !== null}
                    onClick={() => void handleGate("rejected")}
                    className="text-red"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                    <span>{resolvingDecision === "rejected" ? "Declining…" : "Decline"}</span>
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <ValuePill tone={gate.status === "approved" ? "green" : "red"} className="mx-0">
                Gate {gate.status} by {gate.resolved_by ?? "human"}
                {gate.resolution_note ? ` — ${gate.resolution_note}` : ""}
              </ValuePill>
              <span translate="no" className="font-mono text-[11px] text-ink-3">
                {gate.id}
              </span>
            </div>
          )}
        </div>
      ) : null}
    </article>
  );
}
