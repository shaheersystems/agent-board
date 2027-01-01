"use client";

import { useState } from "react";
import { Check, ChevronRight, Copy, Search, X } from "lucide-react";
import { Button } from "@/components/atoms/Button";

type JsonLike = string | number | boolean | null | JsonLike[] | { [key: string]: JsonLike };

function matchesQuery(value: unknown, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  try {
    return JSON.stringify(value).toLowerCase().includes(q);
  } catch {
    return false;
  }
}

function JsonNode({
  name,
  value,
  depth,
  query,
}: {
  name?: string;
  value: unknown;
  depth: number;
  query: string;
}) {
  const isObject = value !== null && typeof value === "object";
  const isArray = Array.isArray(value);
  const [open, setOpen] = useState(depth < 2 || Boolean(query));

  if (!isObject) {
    let valClass = "text-ink";
    let display = String(value);
    if (typeof value === "string") {
      valClass = "text-green";
      display = `"${value}"`;
    } else if (typeof value === "number") {
      valClass = "text-orange tabular-nums";
    } else if (typeof value === "boolean") {
      valClass = "text-accent-ink";
    } else if (value === null || value === undefined) {
      valClass = "text-ink-3 italic";
      display = "null";
    }

    return (
      <div className="flex items-baseline gap-1.5 rounded-[5px] px-1.5 py-0.5 font-mono text-[12px] leading-[18px] transition-colors duration-100 hover:bg-hover">
        {name !== undefined ? (
          <>
            <span className="shrink-0 text-ink-2">{name}</span>
            <span className="text-ink-3">:</span>
          </>
        ) : null}
        <span className={`break-all ${valClass}`}>{display}</span>
      </div>
    );
  }

  const entries = isArray
    ? (value as unknown[]).map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);

  const filtered = query
    ? entries.filter(
        ([k, v]) => k.toLowerCase().includes(query.toLowerCase()) || matchesQuery(v, query)
      )
    : entries;

  const openBrace = isArray ? "[" : "{";
  const closeBrace = isArray ? "]" : "}";

  return (
    <div className="font-mono text-[12px] leading-[18px]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-1 rounded-[5px] px-1 py-0.5 text-left transition-colors duration-100 hover:bg-hover"
      >
        <ChevronRight
          aria-hidden="true"
          className={`size-3 shrink-0 text-ink-3 transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] ${
            open ? "rotate-90" : ""
          }`}
        />
        {name !== undefined ? (
          <>
            <span className="text-ink">{name}</span>
            <span className="text-ink-3">:</span>
          </>
        ) : null}
        <span className="text-ink-3 tabular-nums">
          {openBrace}
          {!open
            ? ` ${entries.length} ${entries.length === 1 ? "item" : "items"} ${closeBrace}`
            : ""}
        </span>
      </button>

      {open ? (
        <div className="ml-3 border-l border-line pl-2.5">
          {filtered.length === 0 ? (
            <div className="px-1.5 py-0.5 text-[11px] text-ink-3">empty</div>
          ) : (
            filtered.map(([k, v]) => (
              <JsonNode key={k} name={k} value={v} depth={depth + 1} query={query} />
            ))
          )}
          <div className="px-1 text-ink-3">{closeBrace}</div>
        </div>
      ) : null}
    </div>
  );
}

export function JsonTree({
  title,
  meta,
  data,
}: {
  title: string;
  meta?: string;
  data: JsonLike | Record<string, unknown>;
}) {
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState(false);

  function copyJson() {
    void navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="overflow-hidden rounded-card bg-surface shadow-card">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="min-w-0">
          <div className="truncate text-[13px] font-medium text-ink">{title}</div>
          {meta ? (
            <div translate="no" className="font-mono text-[11px] text-ink-3 tabular-nums">
              {meta}
            </div>
          ) : null}
        </div>
        <Button variant="quiet" size="xs" onClick={copyJson} className="shrink-0">
          {copied ? (
            <Check className="size-3.5 text-green" aria-hidden="true" />
          ) : (
            <Copy className="size-3.5" aria-hidden="true" />
          )}
          <span className="inline-grid">
            <span className={`col-start-1 row-start-1 ${copied ? "invisible" : "visible"}`}>
              Copy JSON
            </span>
            <span className={`col-start-1 row-start-1 ${copied ? "visible" : "invisible"}`}>
              Copied
            </span>
          </span>
        </Button>
      </div>

      <div className="border-b border-line bg-inset/70 px-3 py-2">
        <div className="relative flex items-center">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 size-3.5 text-ink-3"
          />
          <input
            type="search"
            name="json-filter"
            autoComplete="off"
            spellCheck={false}
            aria-label="Filter JSON keys or values"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter keys or values…"
            className="h-7 w-full rounded-full bg-surface pr-7 pl-8 text-[12px] text-ink placeholder:text-ink-3 shadow-hairline transition-shadow duration-150 outline-none focus:ring-2 focus:ring-accent/35 [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear JSON filter"
              onClick={() => setQuery("")}
              className="absolute right-2.5 text-ink-3 transition-colors duration-150 hover:text-ink"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <div translate="no" className="max-h-[65vh] overflow-auto overscroll-contain p-3">
        <JsonNode name="ax_payload" value={data} depth={0} query={query} />
      </div>
    </div>
  );
}
