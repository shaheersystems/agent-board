"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, FileCode2, RotateCcw, X } from "lucide-react";
import { api } from "@/api";
import { Button } from "@/components/atoms/Button";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { ValuePill } from "@/components/atoms/ValuePill";
import { JsonTree } from "@/components/mission/json-tree";
import CodeBlock from "@/components/primitives/CodeBlock";
import LoadingState from "@/components/primitives/LoadingState";
import { ScrollArea } from "@/components/ui/scroll-area";
import { parseUnifiedPatchToDiffRows } from "@/lib/diff-parser";
import type {
  FileSnippetResult,
  GitDiffResult,
  InspectorTarget,
  ScopeClaim,
} from "@/types";

interface InspectorDrawerProps {
  boardId: string;
  target: InspectorTarget | null;
  claims: ScopeClaim[];
  onClose: () => void;
  onSelectTarget: (target: InspectorTarget) => void;
}

export function InspectorDrawer({
  boardId,
  target,
  claims,
  onClose,
  onSelectTarget,
}: InspectorDrawerProps) {
  const [fileData, setFileData] = useState<FileSnippetResult | null>(null);
  const [diffData, setDiffData] = useState<GitDiffResult | null>(null);
  const [selectedDiffFileIdx, setSelectedDiffFileIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    if (!target || target.kind === "raw_ax" || target.kind === "claims") {
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    if (target.kind === "file") {
      api
        .getFileSnippet(boardId, target.ref)
        .then((res) => {
          if (!cancelled) {
            setFileData(res);
            setDiffData(null);
          }
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else if (target.kind === "diff") {
      api
        .getGitDiff(boardId, {
          commit: target.commit,
          base: target.base,
          head: target.head,
          branch: target.branch,
          file: target.file,
        })
        .then((res) => {
          if (!cancelled) {
            setDiffData(res);
            setSelectedDiffFileIdx(0);
            setFileData(null);
          }
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [boardId, target, reloadNonce]);

  const activeDiffFile = diffData?.files[selectedDiffFileIdx] ?? null;
  const diffRows = useMemo(() => {
    if (!activeDiffFile) return [];
    return parseUnifiedPatchToDiffRows(activeDiffFile.hunks);
  }, [activeDiffFile]);

  const activeTab = target?.kind ?? "claims";
  const hasMessage = Boolean(target && "message" in target && target.message);
  const isFile = activeTab === "file";

  // Keep wayfinding honest: show "File" when inspecting a local file snippet
  const tabOptions = isFile
    ? hasMessage
      ? (["File", "Diff", "Claims", "Raw AX"] as const)
      : (["File", "Diff", "Claims"] as const)
    : hasMessage
      ? (["Diff", "Claims", "Raw AX"] as const)
      : (["Diff", "Claims"] as const);

  const currentTabLabel =
    activeTab === "file"
      ? "File"
      : activeTab === "claims"
        ? "Claims"
        : activeTab === "raw_ax" && hasMessage
          ? "Raw AX"
          : "Diff";

  return (
    <aside
      aria-label="Context inspector"
      className="flex h-full w-[440px] max-w-full shrink-0 flex-col border-l border-line bg-page xl:w-[500px]"
    >
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line bg-surface px-3.5">
        <SegmentedControl
          label="Inspector view"
          options={tabOptions}
          value={currentTabLabel}
          onChange={(label) => {
            if (label === "File" && target?.kind === "file") {
              onSelectTarget(target);
            } else if (label === "Diff") {
              onSelectTarget({ kind: "diff", label: "Working tree vs HEAD" });
            } else if (label === "Claims") {
              onSelectTarget({ kind: "claims" });
            } else if (label === "Raw AX" && target && "message" in target && target.message) {
              onSelectTarget({ kind: "raw_ax", message: target.message });
            }
          }}
          className="h-7 [&_button]:px-2.5 [&_button]:text-[12px]"
        />

        <Button
          variant="quiet"
          size="xs"
          onClick={onClose}
          aria-label="Close inspector"
          className="size-7 px-0"
        >
          <X className="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      <ScrollArea className="min-h-0 flex-1 overscroll-contain">
        <div className="p-4">
          {loading ? (
            <div className="py-6">
              <LoadingState variant="Orbit" label="Reading repository…" />
            </div>
          ) : error ? (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 rounded-card bg-red-tint p-3.5 text-[12.5px] text-red shadow-hairline"
            >
              <span className="leading-relaxed">{error}</span>
              <Button
                variant="secondary"
                size="xs"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="shrink-0"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                <span>Retry</span>
              </Button>
            </div>
          ) : activeTab === "file" && fileData ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11.5px] text-ink-3 tabular-nums">
                  Lines {fileData.start_line}–{fileData.end_line} of {fileData.total_lines}
                </span>
                <a
                  href={fileData.vscode_uri}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-surface px-2.5 text-[12px] font-medium text-ink shadow-btn transition-[background-color,transform] duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-inset active:scale-[0.97]"
                >
                  <span>VS Code</span>
                  <ExternalLink className="size-3 text-ink-3" aria-hidden="true" />
                </a>
              </div>
              <CodeBlock
                variant="Code"
                filename={fileData.path}
                startLine={fileData.start_line}
                lines={fileData.content.split("\n")}
                code={fileData.content}
              />
            </div>
          ) : activeTab === "diff" && diffData ? (
            <div className="space-y-3">
              <div>
                <h2 translate="no" className="font-mono text-[12.5px] font-semibold text-ink">
                  {diffData.title}
                </h2>
                <p className="mt-0.5 text-[12px] text-ink-3 tabular-nums">
                  {diffData.files.length} changed file{diffData.files.length === 1 ? "" : "s"}
                  {diffData.truncated ? " (truncated)" : ""}
                </p>
              </div>

              {diffData.files.length > 1 ? (
                <div className="flex flex-wrap gap-1.5">
                  {diffData.files.map((f, idx) => (
                    <Button
                      key={f.path}
                      variant={idx === selectedDiffFileIdx ? "primary" : "secondary"}
                      size="xs"
                      onClick={() => setSelectedDiffFileIdx(idx)}
                      className="font-mono text-[11px]"
                    >
                      <span translate="no" className="max-w-[170px] truncate">
                        {f.path}
                      </span>
                      <span className="tabular-nums opacity-80">
                        +{f.additions}/-{f.deletions}
                      </span>
                    </Button>
                  ))}
                </div>
              ) : null}

              {!activeDiffFile || diffRows.length === 0 ? (
                <div className="rounded-card bg-surface p-6 text-center text-[12.5px] text-ink-3 shadow-hairline">
                  Working tree is clean — no diff hunks found.
                </div>
              ) : (
                <CodeBlock
                  variant="Diff"
                  filename={activeDiffFile.path}
                  diff={diffRows}
                  code={activeDiffFile.hunks}
                />
              )}
            </div>
          ) : activeTab === "raw_ax" && target?.kind === "raw_ax" ? (
            <JsonTree
              title="Raw AX MCP Payload"
              meta={`${target.message.id} · seq #${target.message.seq}`}
              data={(target.message.raw_ax ?? target.message) as Record<string, unknown>}
            />
          ) : (
            <div className="space-y-3.5">
              <div>
                <h2 className="text-[13px] font-semibold text-ink">Active scope claims</h2>
                <p className="mt-1 text-[12px] leading-relaxed text-ink-2">
                  Soft file &amp; branch ownership declared via{" "}
                  <code
                    translate="no"
                    className="rounded bg-inset px-1.5 py-0.5 font-mono text-[11px] text-ink shadow-hairline"
                  >
                    board_claim
                  </code>
                  .
                </p>
              </div>

              {claims.length === 0 ? (
                <div className="rounded-card bg-surface p-6 text-center text-[12.5px] text-ink-3 shadow-hairline">
                  No active file or branch claims right now.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {claims.map((claim) => (
                    <div key={claim.id} className="rounded-card bg-surface p-3.5 shadow-card">
                      <div className="flex items-center justify-between gap-2">
                        <span translate="no" className="text-[13px] font-semibold text-ink">
                          {claim.agent_name ?? claim.agent_id}
                        </span>
                        {claim.branch ? (
                          <ValuePill tone="neutral" className="mx-0 font-mono text-[10.5px]">
                            <span translate="no">{claim.branch}</span>
                          </ValuePill>
                        ) : null}
                      </div>

                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {claim.paths.map((p) => {
                          const clean = p.replace(/\*+$/, "").replace(/\/$/, "");
                          return (
                            <Button
                              key={p}
                              variant="secondary"
                              size="xs"
                              onClick={() => onSelectTarget({ kind: "file", ref: clean })}
                              className="max-w-full font-mono text-[11px]"
                            >
                              <FileCode2
                                className="size-3 shrink-0 text-accent-ink"
                                aria-hidden="true"
                              />
                              <span translate="no" className="truncate">
                                {p}
                              </span>
                            </Button>
                          );
                        })}
                      </div>

                      {claim.note ? (
                        <p className="mt-2 text-[12px] leading-relaxed text-ink-2">{claim.note}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}
