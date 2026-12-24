/**
 * The rows of a `tree` answer (M27-24), for the Explorer's table. Client-safe:
 * it imports nothing from the server. Every string is shown through `visible`;
 * a field of the wrong type is dropped.
 */

import { visible } from "./safetext";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 300): string | null => (typeof v === "string" ? visible(v.slice(0, max)) : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export interface TreeRow {
  path: string;
  kind: string;
  size: number | null;
  verdict: string | null;
  what: string | null;
}

export const TREE_ROWS_SHOWN = 300;

/** The rows of a `tree` answer; null when the result is not a tree. */
export function treeRows(result: Record<string, unknown>): { rows: TreeRow[]; total: number; truncated: boolean } | null {
  if (!Array.isArray(result.items)) return null;
  const items = result.items as unknown[];
  const rows = items.slice(0, TREE_ROWS_SHOWN).flatMap((i): TreeRow[] => {
    if (!isObj(i)) return [];
    const path = str(i.path);
    if (path === null) return [];
    // The player's words first ("battlehoned can edit"), never the level's code.
    const verdict = isObj(i.verdict)
      ? (str(i.verdict.label, 80) ?? str(i.verdict.words, 80) ?? str(i.verdict.level, 40))
      : str(i.verdict, 40);
    const explained = isObj(i.explained) ? i.explained : null;
    const plain = explained && isObj(explained.plain) ? str(explained.plain.what, 200) : null;
    return [{ path, kind: str(i.kind, 20) ?? "?", size: num(i.size), verdict, what: plain }];
  });
  return { rows, total: items.length, truncated: result.truncated === true };
}
