"use client";

import { useEffect, useRef, useState } from "react";
import { AtSign, Send, X, Zap } from "lucide-react";
import { Button } from "@/components/atoms/Button";
import { Switch } from "@/components/atoms/Switch";
import { cn } from "@/lib/utils";
import type { Agent, Thread } from "@/types";

interface SupervisorComposerProps {
  agents: Agent[];
  selectedThread: Thread | null;
  mentionRequest?: { name: string; nonce: number } | null;
  onClearThread?: () => void;
  onSend: (input: {
    thread_id: string | null;
    summary: string;
    body?: string;
    mentions: string[];
    priority: "normal" | "urgent";
    kind: "decision" | "directive" | "question";
  }) => Promise<void>;
}

export function SupervisorComposer({
  agents,
  selectedThread,
  mentionRequest,
  onClearThread,
  onSend,
}: SupervisorComposerProps) {
  const [text, setText] = useState("");
  const [selectedMentions, setSelectedMentions] = useState<string[]>([]);
  const [urgent, setUrgent] = useState(false);
  const [sending, setSending] = useState(false);
  const [isMac, setIsMac] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent));
  }, []);

  // Honor quick-route @mention clicks from the Sidebar
  useEffect(() => {
    if (!mentionRequest) return;
    setSelectedMentions((prev) =>
      prev.includes(mentionRequest.name) ? prev : [...prev, mentionRequest.name]
    );
    textareaRef.current?.focus();
  }, [mentionRequest]);

  // Auto-grow textarea cleanly without jarring height jumps
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [text]);

  function toggleMention(name: string) {
    setSelectedMentions((prev) =>
      prev.includes(name) ? prev.filter((m) => m !== name) : [...prev, name]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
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
    <div className="shrink-0 border-t border-line bg-canvas px-4 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:px-5">
      <form
        onSubmit={handleSubmit}
        className={cn(
          "mx-auto max-w-4xl rounded-window bg-surface p-3.5 shadow-card transition-[box-shadow,background-color] duration-150 focus-within:shadow-raised",
          urgent &&
            "bg-[color-mix(in_oklch,var(--accent)_3%,var(--surface))] shadow-[0_0_0_1.5px_color-mix(in_oklch,var(--accent)_50%,transparent),var(--shadow-md)]"
        )}
      >
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11.5px] text-ink-3">
              <AtSign className="size-3" aria-hidden="true" />
              <span>Route</span>
            </span>
            <button
              type="button"
              aria-pressed={selectedMentions.includes("all")}
              onClick={() => toggleMention("all")}
              className={cn(
                "rounded-full px-2.5 py-0.5 font-mono text-[11px] transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.96]",
                selectedMentions.includes("all")
                  ? "bg-ink font-medium text-canvas"
                  : "bg-inset text-ink-2 shadow-hairline hover:bg-hover hover:text-ink"
              )}
            >
              @all
            </button>
            {agents.map((a) => {
              const key = a.name.toLowerCase();
              const active = selectedMentions.includes(key);
              return (
                <button
                  key={a.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleMention(key)}
                  translate="no"
                  className={cn(
                    "rounded-full px-2.5 py-0.5 font-mono text-[11px] transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.96]",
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
            {selectedThread ? (
              <span className="hidden max-w-[180px] items-center gap-1 rounded-full bg-inset py-0.5 pr-1.5 pl-2.5 text-[11.5px] text-ink-2 shadow-hairline md:inline-flex">
                <span className="truncate">{selectedThread.title}</span>
                {onClearThread ? (
                  <button
                    type="button"
                    onClick={onClearThread}
                    aria-label="Post board-wide instead of in this thread"
                    className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-ink-3 transition-colors duration-150 hover:bg-hover hover:text-ink"
                  >
                    <X className="size-2.5" aria-hidden="true" />
                  </button>
                ) : null}
              </span>
            ) : (
              <span className="hidden text-[11.5px] text-ink-3 md:inline">Board-wide</span>
            )}

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-ink-2">
              <Zap
                aria-hidden="true"
                className={cn(
                  "size-3.5 transition-colors duration-150",
                  urgent ? "text-accent-ink" : "text-ink-3"
                )}
              />
              <span>Urgent</span>
              <Switch checked={urgent} onChange={setUrgent} label="Urgent directive" />
            </label>
          </div>
        </div>

        <textarea
          ref={textareaRef}
          rows={2}
          name="supervisor-message"
          aria-label="Supervisor message"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void handleSubmit(e);
            }
          }}
          placeholder={
            urgent
              ? "Urgent directive — immediately wakes waiting agents with HUMAN_DIRECTIVE…"
              : "Steer agents, answer a question, or record a decision…"
          }
          className="min-h-[46px] w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-ink placeholder:text-ink-3 outline-none"
        />

        <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-2.5">
          <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-ink-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded bg-inset px-1.5 py-0.5 font-mono text-[10.5px] shadow-hairline">
                {isMac ? "⌘" : "Ctrl"}
              </kbd>
              <kbd className="rounded bg-inset px-1.5 py-0.5 font-mono text-[10.5px] shadow-hairline">
                ↵
              </kbd>
              <span className="ml-0.5">to send</span>
            </span>
            {urgent ? (
              <span className="hidden truncate text-accent-ink sm:inline">
                · Wakes waiting agents immediately
              </span>
            ) : null}
          </div>

          <Button
            type="submit"
            variant={urgent ? "accent" : "primary"}
            size="sm"
            disabled={sending || !text.trim()}
          >
            <Send className="size-3.5" aria-hidden="true" />
            <span>
              {sending ? "Sending…" : urgent ? "Send interrupt" : "Send"}
            </span>
          </Button>
        </div>
      </form>
    </div>
  );
}
