import { parsePatch } from "diff";
import type { DiffRow } from "@/components/primitives/CodeBlock";

/**
 * Converts a unified git patch string into Beautiful UI CodeBlock's DiffRow[] structure.
 */
export function parseUnifiedPatchToDiffRows(patchText: string): DiffRow[] {
  const parsed = parsePatch(patchText);
  const rows: DiffRow[] = [];

  for (const file of parsed) {
    for (const h of file.hunks) {
      let oldLine = h.oldStart;
      let curLine = h.newStart;

      for (const raw of h.lines) {
        if (raw.startsWith("\\")) continue;
        if (raw.startsWith("+")) {
          rows.push({
            old: null,
            cur: curLine++,
            type: "add",
            pieces: [{ text: raw.slice(1) }],
          });
        } else if (raw.startsWith("-")) {
          rows.push({
            old: oldLine++,
            cur: null,
            type: "del",
            pieces: [{ text: raw.slice(1) }],
          });
        } else {
          rows.push({
            old: oldLine++,
            cur: curLine++,
            type: "ctx",
            pieces: [{ text: raw.startsWith(" ") ? raw.slice(1) : raw }],
          });
        }
      }
    }
  }

  return rows;
}
