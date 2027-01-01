"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Terminal } from "lucide-react";
import { api } from "@/api";
import { Button } from "@/components/atoms/Button";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { ConnectSnippets } from "@/types";

interface ConnectModalProps {
  boardId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const TABS = ["Claude Code", "Codex", "Antigravity", "AX Prompt"] as const;
type TabLabel = (typeof TABS)[number];

export function ConnectModal({ boardId, open, onOpenChange }: ConnectModalProps) {
  const [snippets, setSnippets] = useState<ConnectSnippets | null>(null);
  const [tab, setTab] = useState<TabLabel>("Claude Code");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    void api.getConnectSnippets(boardId).then(setSnippets);
  }, [boardId, open]);

  function copy(key: string, text: string) {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-window bg-surface shadow-overlay sm:max-w-2xl">
        <DialogHeader className="min-w-0 pr-8">
          <DialogTitle>Connect an AI Agent</DialogTitle>
          <DialogDescription>
            Attach Claude Code, Codex, Antigravity, or any MCP client to this board over Streamable
            HTTP or stdio.
          </DialogDescription>
        </DialogHeader>

        {!snippets ? (
          <p className="py-6 text-[13px] text-ink-3">Loading connection snippets…</p>
        ) : (
          <div className="min-w-0 space-y-4">
            <SegmentedControl
              label="Choose MCP client"
              options={TABS}
              value={tab}
              onChange={setTab}
              className="w-full"
            />

            {tab === "Claude Code" ? (
              <div className="min-w-0 space-y-4">
                <CommandBlock
                  label="Register via CLI (Streamable HTTP)"
                  command={snippets.claude_code_cli}
                  copied={copiedKey === "claude_cli"}
                  onCopy={() => copy("claude_cli", snippets.claude_code_cli)}
                />
                <SnippetBlock
                  label="Or add to project .mcp.json"
                  code={snippets.claude_code_json}
                  copied={copiedKey === "claude_json"}
                  onCopy={() => copy("claude_json", snippets.claude_code_json)}
                />
              </div>
            ) : tab === "Codex" ? (
              <SnippetBlock
                label="~/.codex/config.toml (stdio bridge or Streamable HTTP)"
                code={snippets.codex_toml}
                copied={copiedKey === "codex"}
                onCopy={() => copy("codex", snippets.codex_toml)}
              />
            ) : tab === "Antigravity" ? (
              <div className="min-w-0 space-y-4">
                <SnippetBlock
                  label="MCP server JSON (stdio bridge)"
                  code={snippets.antigravity_json}
                  copied={copiedKey === "agy"}
                  onCopy={() => copy("agy", snippets.antigravity_json)}
                />
                <SnippetBlock
                  label="Direct Streamable HTTP URL"
                  code={snippets.http_mcp_url}
                  copied={copiedKey === "http"}
                  onCopy={() => copy("http", snippets.http_mcp_url)}
                />
              </div>
            ) : (
              <SnippetBlock
                label="Paste into CLAUDE.md, AGENTS.md, or agent system instructions"
                code={snippets.ax_system_prompt}
                copied={copiedKey === "prompt"}
                onCopy={() => copy("prompt", snippets.ax_system_prompt)}
                wrap
              />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CopyLabelButton({ copied, onCopy }: { copied: boolean; onCopy: () => void }) {
  return (
    <Button variant="quiet" size="xs" onClick={onCopy} className="h-6 shrink-0 px-2">
      {copied ? (
        <Check className="size-3 text-green" aria-hidden="true" />
      ) : (
        <Copy className="size-3" aria-hidden="true" />
      )}
      <span className="inline-grid">
        <span className={`col-start-1 row-start-1 ${copied ? "invisible" : "visible"}`}>Copy</span>
        <span className={`col-start-1 row-start-1 ${copied ? "visible" : "invisible"}`}>
          Copied
        </span>
      </span>
    </Button>
  );
}

function CommandBlock({
  label,
  command,
  copied,
  onCopy,
}: {
  label: string;
  command: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <span className="block text-[12px] font-medium text-ink-2">{label}</span>
      <div className="overflow-hidden rounded-card bg-inset shadow-hairline">
        <div className="flex items-center justify-between border-b border-line bg-surface/75 px-3 py-1.5">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-ink-3">
            <Terminal className="size-3" aria-hidden="true" />
            <span>shell</span>
          </span>
          <CopyLabelButton copied={copied} onCopy={onCopy} />
        </div>
        <div translate="no" className="w-full overflow-x-auto px-3.5 py-3">
          <pre className="m-0 font-mono text-[12px] text-ink">
            <span className="select-none text-ink-3">$ </span>
            {command}
          </pre>
        </div>
      </div>
    </div>
  );
}

function SnippetBlock({
  label,
  code,
  copied,
  onCopy,
  wrap = false,
}: {
  label: string;
  code: string;
  copied: boolean;
  onCopy: () => void;
  wrap?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[12px] font-medium text-ink-2">{label}</span>
        <CopyLabelButton copied={copied} onCopy={onCopy} />
      </div>
      <div translate="no" className="w-full overflow-hidden rounded-card bg-inset shadow-hairline">
        <pre
          className={cn(
            "max-h-56 w-full overflow-auto overscroll-contain p-3.5 font-mono text-[12px] leading-relaxed text-ink",
            wrap && "whitespace-pre-wrap break-words"
          )}
        >
          {code}
        </pre>
      </div>
    </div>
  );
}
