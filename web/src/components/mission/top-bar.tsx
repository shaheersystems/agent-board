"use client";

import { useEffect, useRef, useState } from "react";
import {
  GitBranch,
  Moon,
  Pause,
  Play,
  Plug,
  Search,
  Sun,
  X,
} from "lucide-react";
import { Button } from "@/components/atoms/Button";
import { ValuePill } from "@/components/atoms/ValuePill";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Board, GitInfo } from "@/types";

interface TopBarProps {
  boards: Board[];
  activeBoard: Board | null;
  gitInfo: GitInfo | null;
  connected: boolean;
  pendingGatesCount: number;
  trippedBreakersCount: number;
  searchQuery: string;
  onSelectBoard: (boardId: string) => void;
  onSearchChange: (q: string) => void;
  onToggleBoardPause: () => void;
  onOpenConnect: () => void;
  onOpenWorkingDiff: () => void;
}

export function TopBar({
  boards,
  activeBoard,
  gitInfo,
  connected,
  pendingGatesCount,
  trippedBreakersCount,
  searchQuery,
  onSelectBoard,
  onSearchChange,
  onToggleBoardPause,
  onOpenConnect,
  onOpenWorkingDiff,
}: TopBarProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function toggleTheme() {
    const next = !isDark;
    const root = document.documentElement;
    root.classList.add("theme-switching");
    root.classList.toggle("dark", next);
    setIsDark(next);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        root.classList.remove("theme-switching");
      });
    });
  }

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-4">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex size-7 items-center justify-center rounded-full bg-ink font-mono text-[11px] font-semibold text-canvas shadow-btn">
            AB
          </div>
          <span className="text-[14px] font-semibold tracking-[-0.02em] text-ink">
            Agent Board
          </span>
        </div>

        <span className="h-4 w-px bg-line" />

        {activeBoard ? (
          <Select value={activeBoard.id} onValueChange={onSelectBoard}>
            <SelectTrigger className="h-8 w-[184px] rounded-full border-0 bg-inset px-3 text-[12.5px] font-medium text-ink shadow-hairline">
              <SelectValue placeholder="Workspace" />
            </SelectTrigger>
            <SelectContent className="rounded-card bg-surface shadow-overlay">
              {boards.map((b) => (
                <SelectItem key={b.id} value={b.id} className="text-[12.5px]">
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        {gitInfo?.is_git_repo ? (
          <Button
            variant="secondary"
            size="xs"
            onClick={onOpenWorkingDiff}
            title="Inspect local working tree diff"
            className="hidden font-mono md:inline-flex"
          >
            <GitBranch className="size-3.5 text-ink-3" />
            <span>{gitInfo.branch ?? "no commits"}</span>
            {gitInfo.dirty_count > 0 ? (
              <ValuePill tone="orange" className="ml-0.5 text-[10.5px]">
                {gitInfo.dirty_count}
              </ValuePill>
            ) : null}
          </Button>
        ) : null}

        <span className="hidden items-center gap-1.5 rounded-full bg-inset px-2.5 py-1 text-[11.5px] font-medium text-ink-2 shadow-hairline lg:inline-flex">
          <span
            className={`size-1.5 rounded-full ${connected ? "bg-green" : "bg-orange"}`}
          />
          <span>{connected ? "Live" : "Reconnecting"}</span>
        </span>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative hidden sm:block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-ink-3" />
          <input
            ref={searchRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search activity..."
            className="h-8 w-48 rounded-full bg-inset pr-8 pl-8 text-[12.5px] text-ink placeholder:text-ink-3 shadow-hairline outline-none transition-[width,box-shadow] duration-150 focus:w-64 focus:bg-surface focus:ring-2 focus:ring-accent/30"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-ink-3 hover:text-ink"
            >
              <X className="size-3.5" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink-3 shadow-hairline">
              /
            </kbd>
          )}
        </div>

        {pendingGatesCount > 0 ? (
          <ValuePill tone="orange" className="h-7 px-2.5 text-[12px]">
            {pendingGatesCount} gate{pendingGatesCount > 1 ? "s" : ""}
          </ValuePill>
        ) : null}

        {trippedBreakersCount > 0 ? (
          <ValuePill tone="red" className="h-7 px-2.5 text-[12px]">
            {trippedBreakersCount} breaker{trippedBreakersCount > 1 ? "s" : ""}
          </ValuePill>
        ) : null}

        <Button
          variant="quiet"
          size="xs"
          onClick={toggleTheme}
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
          className="size-7 px-0"
        >
          {isDark ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
        </Button>

        {activeBoard ? (
          <Button
            variant={activeBoard.paused ? "accent" : "secondary"}
            size="sm"
            onClick={onToggleBoardPause}
          >
            {activeBoard.paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
            <span>{activeBoard.paused ? "Resume" : "Pause"}</span>
          </Button>
        ) : null}

        <Button variant="primary" size="sm" onClick={onOpenConnect}>
          <Plug className="size-3.5" />
          <span>Connect</span>
        </Button>
      </div>
    </header>
  );
}
