"use client";

import { useState } from "react";
import { AtSign, Send, Zap } from "lucide-react";
import { Button } from "@/components/atoms/Button";
import { Switch } from "@/components/atoms/Switch";
import { cn } from "@/lib/utils";
import type { Agent, Thread } from "@/types";

interface SupervisorComposerProps {
  agents: Agent[];
  selectedThread: Thread | null;
  onSend: (input: {
    thread_id: string | null;
    summary: string;
    body?: string;
    mentions: string[];
    priority: "normal" | "urgent";
    kind: "decision" | "directive" | "question";
  }) => Promise<void>;
}

export function SupervisorComposer({ agents, selectedThread, onSend }: SupervisorComposerProps) {
  const [text, setText] = useState("");
  const [selectedMentions, setSelectedMentions] = useState<string[]>([]);
  const [urgent, setUrgent] = useState(false);
  const [sending, setSending] = useState(false);

  function toggleMention(name: string) {
    setSelectedMentions((prev) =>
      prev.includes(name) ? prev.filter((m) => m !== name) : [...prev, name]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    const lines = trimmed.split(/\r?\n/);
    const summary = lines[0]!.slice(0, 220);
    const body = lines.length > 1 ? lines.slice(1).join("\n").trim() : undefined;

    setSending(true);
    try {
      await onSend({
        thread_id: selectedThread?.id ?? null,
        summary,
        body,
        mentions: selectedMentions,
        priority: urgent ? "urgent" : "normal",
        kind: urgent ? "directive" : "decision",
      });
      setText("");
      setUrgent(false);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="shrink-0 border-t border-line bg-canvas px-5 py-3.5">
      <form
        onSubmit={handleSubmit}
        className={cn(
          "mx-auto max-w-4xl rounded-window bg-surface p-3.5 shadow-card transition-shadow duration-150 focus-within:shadow-raised",
          urgent && "ring-2 ring-accent/40"
        )}
      >
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11.5px] text-ink-3">
              <AtSign className="size-3" />
              <span>Route</span>
            </span>
            <button
              type="button"
              onClick={() => toggleMention("all")}
              className={cn(
                "rounded-full px-2.5 py-0.5 font-mono text-[11px] transition-colors",
                selectedMentions.includes("all")
                  ? "bg-ink font-medium text-canvas"
                  : "bg-inset text-ink-2 shadow-hairline hover:bg-hover hover:text-ink"
              )}
            >
              @all
            </button>
            {agents.map((a) => {
              const active = selectedMentions.includes(a.name.toLowerCase());
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => toggleMention(a.name.toLowerCase())}
                  className={cn(
                    "rounded-full px-2.5 py-0.5 font-mono text-[11px] transition-colors",
                    active
                      ? "bg-ink font-medium text-canvas"
                      : "bg-inset text-ink-2 shadow-hairline hover:bg-hover hover:text-ink"
                  )}
                >
                  @{a.name}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden text-[11.5px] text-ink-3 md:inline">
              {selectedThread ? selectedThread.title : "Board-wide"}
            </span>
            <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] font-medium text-ink-2">
              <Zap className={cn("size-3.5", urgent ? "text-accent-ink" : "text-ink-3")} />
              <span>Urgent</span>
              <Switch checked={urgent} onChange={setUrgent} label="Urgent directive" />
            </label>
          </div>
        </div>

        <textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              void handleSubmit(e);
            }
          }}
          placeholder={
            urgent
              ? "Urgent directive — immediately wakes waiting agents with HUMAN_DIRECTIVE..."
              : "Steer agents, answer a question, or record a decision..."
          }
          className="min-h-[48px] w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-ink placeholder:text-ink-3 outline-none"
        />

        <div className="mt-2 flex items-center justify-between border-t border-line pt-2.5">
          <div className="flex items-center gap-1 text-[11.5px] text-ink-3">
            <kbd className="rounded bg-inset px-1.5 py-0.5 font-mono text-[10.5px] shadow-hairline">
              Ctrl
            </kbd>
            <span>+</span>
            <kbd className="rounded bg-inset px-1.5 py-0.5 font-mono text-[10.5px] shadow-hairline">
              ↵
            </kbd>
            <span className="ml-1">to send</span>
          </div>

          <Button
            type="submit"
            variant={urgent ? "accent" : "primary"}
            size="sm"
            disabled={sending || !text.trim()}
          >
            <Send className="size-3.5" />
            <span>{urgent ? "Send interrupt" : "Send"}</span>
          </Button>
        </div>
      </form>
    </div>
  );
}
