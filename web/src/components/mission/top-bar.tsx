"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  GitBranch,
  Moon,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  Plug,
  Search,
  ShieldAlert,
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { Board, GitInfo } from "@/types";

interface TopBarProps {
  boards: Board[];
  activeBoard: Board | null;
  gitInfo: GitInfo | null;
  connected: boolean;
  pendingGatesCount: number;
  trippedBreakersCount: number;
  claimsCount: number;
  showInspector: boolean;
  searchQuery: string;
  onSelectBoard: (boardId: string) => void;
  onSearchChange: (q: string) => void;
  onToggleBoardPause: () => void;
  onOpenConnect: () => void;
  onOpenWorkingDiff: () => void;
  onToggleInspector: () => void;
  onOpenMobileSidebar: () => void;
  onFocusAttention: () => void;
}

function BrandMark() {
  return (
    <div
      aria-hidden="true"
      className="flex size-7 shrink-0 items-center justify-center rounded-control bg-ink text-canvas shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_1px_2px_rgba(0,0,0,0.12)]"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
        <circle cx="4.25" cy="4.25" r="2" fill="currentColor" />
        <circle cx="11.75" cy="4.25" r="2" fill="currentColor" fillOpacity="0.48" />
        <circle cx="11.75" cy="11.75" r="2" fill="currentColor" />
        <path
          d="M6.25 4.25H9.75M4.25 6.25V9.5C4.25 10.7426 5.25736 11.75 6.5 11.75H9.75"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

export function TopBar({
  boards,
  activeBoard,
  gitInfo,
  connected,
  pendingGatesCount,
  trippedBreakersCount,
  claimsCount,
  showInspector,
  searchQuery,
  onSelectBoard,
  onSearchChange,
  onToggleBoardPause,
  onOpenConnect,
  onOpenWorkingDiff,
  onToggleInspector,
  onOpenMobileSidebar,
  onFocusAttention,
}: TopBarProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [isDark, setIsDark] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = document.activeElement;
      const isEditing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        (target instanceof HTMLElement && target.isContentEditable);

      if (e.key === "/" && !isEditing) {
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

    try {
      localStorage.setItem("agent-board-theme", next ? "dark" : "light");
    } catch {
      // ignore storage errors in restricted environments
    }

    // Keep browser chrome / status bar in sync with active theme
    const themeColor = next ? "#232429" : "#ffffff";
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = themeColor;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        root.classList.remove("theme-switching");
      });
    });
  }

  return (
    <header className="chrome-bar z-20 flex h-13 shrink-0 items-center justify-between gap-2.5 border-b border-line px-3.5 pt-[env(safe-area-inset-top)] sm:px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <Button
          variant="quiet"
          size="xs"
          onClick={onOpenMobileSidebar}
          aria-label="Open agents and threads sidebar"
          className="size-7 px-0 lg:hidden"
        >
          <PanelLeft className="size-4" aria-hidden="true" />
        </Button>

        <div className="flex items-center gap-2">
          <BrandMark />
          <span
            translate="no"
            className="hidden text-[14px] font-semibold tracking-[-0.02em] text-ink sm:inline"
          >
            Agent Board
          </span>
        </div>

        <span aria-hidden="true" className="hidden h-4 w-px bg-line sm:inline-block" />

        {activeBoard ? (
          <Select value={activeBoard.id} onValueChange={onSelectBoard}>
            <SelectTrigger
              aria-label="Select workspace board"
              className="h-7.5 w-[156px] rounded-full border-0 bg-inset px-3 text-[12.5px] font-medium text-ink shadow-hairline sm:w-[184px]"
            >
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
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="secondary"
                size="xs"
                onClick={onOpenWorkingDiff}
                className="hidden font-mono md:inline-flex"
              >
                <GitBranch className="size-3.5 text-ink-3" aria-hidden="true" />
                <span className="max-w-[132px] truncate" translate="no">
                  {gitInfo.branch ?? "no commits"}
                </span>
                {gitInfo.dirty_count > 0 ? (
                  <ValuePill tone="orange" className="ml-0.5 px-1.5 text-[10.5px] tabular-nums">
                    {gitInfo.dirty_count}
                  </ValuePill>
                ) : null}
              </Button>
            </TooltipTrigger>
            <TooltipContent>Inspect working tree diff vs HEAD</TooltipContent>
          </Tooltip>
        ) : null}

        <span
          role="status"
          aria-live="polite"
          className="hidden items-center gap-1.5 rounded-full bg-inset px-2.5 py-1 text-[11.5px] font-medium text-ink-2 shadow-hairline xl:inline-flex"
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full transition-colors duration-200",
              connected ? "bg-green" : "bg-orange"
            )}
          />
          <span>{connected ? "Live" : "Reconnecting…"}</span>
        </span>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2">
        {/* Fixed-width search field — never animates width on focus to prevent toolbar layout shift */}
        <div className="relative hidden sm:block">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3"
          />
          <input
            ref={searchRef}
            type="search"
            name="activity-search"
            autoComplete="off"
            spellCheck={false}
            aria-label="Search activity"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                if (searchQuery) onSearchChange("");
                else searchRef.current?.blur();
              }
            }}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search activity…"
            className="h-7.5 w-48 rounded-full bg-inset pr-8 pl-8 text-[12.5px] text-ink placeholder:text-ink-3 shadow-hairline transition-[background-color,box-shadow] duration-150 outline-none focus:bg-surface focus:ring-2 focus:ring-accent/35 lg:w-60 [&::-webkit-search-cancel-button]:hidden"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => {
                onSearchChange("");
                searchRef.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 transition-colors duration-150 hover:bg-hover hover:text-ink"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          ) : (
            <kbd
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink-3 shadow-hairline transition-opacity duration-150",
                searchFocused ? "opacity-0" : "opacity-100"
              )}
            >
              /
            </kbd>
          )}
        </div>

        {pendingGatesCount > 0 ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onFocusAttention}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-orange-tint px-2.5 text-[12px] font-medium text-orange shadow-[0_0_0_1px_color-mix(in_oklch,var(--orange)_28%,transparent)] transition-[transform,opacity] duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)] hover:opacity-90 active:scale-[0.97]"
              >
                <ShieldAlert className="size-3" aria-hidden="true" />
                <span className="tabular-nums">
                  {pendingGatesCount} gate{pendingGatesCount > 1 ? "s" : ""}
                </span>
              </button>
            </TooltipTrigger>
            <TooltipContent>Filter to pending approval gates</TooltipContent>
          </Tooltip>
        ) : null}

        {trippedBreakersCount > 0 ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onFocusAttention}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-red-tint px-2.5 text-[12px] font-medium text-red shadow-[0_0_0_1px_color-mix(in_oklch,var(--red)_28%,transparent)] transition-[transform,opacity] duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)] hover:opacity-90 active:scale-[0.97]"
              >
                <AlertTriangle className="size-3" aria-hidden="true" />
                <span className="tabular-nums">
                  {trippedBreakersCount} breaker{trippedBreakersCount > 1 ? "s" : ""}
                </span>
              </button>
            </TooltipTrigger>
            <TooltipContent>Review tripped loop circuit breakers</TooltipContent>
          </Tooltip>
        ) : null}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="quiet"
              size="xs"
              onClick={toggleTheme}
              aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              className="size-7 px-0"
            >
              {isDark ? (
                <Sun className="size-3.5" aria-hidden="true" />
              ) : (
                <Moon className="size-3.5" aria-hidden="true" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{isDark ? "Light theme" : "Dark theme"}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="quiet"
              size="xs"
              onClick={onToggleInspector}
              aria-pressed={showInspector}
              aria-label={showInspector ? "Hide inspector" : "Show inspector"}
              className="relative size-7 px-0"
            >
              <PanelRight className="size-3.5" aria-hidden="true" />
              {!showInspector && claimsCount > 0 ? (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 size-1.5 rounded-full bg-orange ring-2 ring-surface"
                />
              ) : null}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{showInspector ? "Hide inspector" : "Show inspector"} (Ctrl+.)</TooltipContent>
        </Tooltip>

        {activeBoard ? (
          <Button
            variant={activeBoard.paused ? "accent" : "secondary"}
            size="sm"
            onClick={onToggleBoardPause}
          >
            {activeBoard.paused ? (
              <Play className="size-3.5" aria-hidden="true" />
            ) : (
              <Pause className="size-3.5" aria-hidden="true" />
            )}
            <span>{activeBoard.paused ? "Resume" : "Pause"}</span>
          </Button>
        ) : null}

        <Button variant="primary" size="sm" onClick={onOpenConnect}>
          <Plug className="size-3.5" aria-hidden="true" />
          <span>Connect</span>
        </Button>
      </div>
    </header>
  );
}
