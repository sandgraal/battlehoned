/**
 * An `explain` answer (M31-15) as the few things a player asks: what the file
 * is, who writes it, how big and how old it is, and whether battlehoned may
 * edit it. Client-safe. Every string is shown through `visible`; a field of
 * the wrong type is dropped. The commands the answer names are text only.
 */

import { visible } from "./safetext";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const obj = (v: unknown): Record<string, unknown> => (isObj(v) ? v : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);
const text = (v: unknown, max = 600): string | null =>
  typeof v === "string" && v !== "" ? visible(v.slice(0, max)) : null;

export interface ExplainAnswer {
  path: string;
  /** Null when battlehoned has no description of the path. */
  what: string | null;
  writtenBy: string | null;
  kind: "file" | "folder" | "other" | null;
  size: number | null;
  changed: string | null;
  absent: boolean;
  /** The verdict in a player's words, and the longer sentence. */
  may: string | null;
  mayWords: string | null;
  /** The newest backup that holds the file. */
  backup: { created: string | null; differs: boolean } | null;
  commands: { does: string; command: string }[];
  /** Paths the name may have meant, when nothing is at this one. */
  candidates: string[];
}

/** The answer's fields; null when the result is not an `explain` report. */
export function explainAnswer(result: Record<string, unknown>): ExplainAnswer | null {
  const path = text(result.query);
  if (path === null || !isObj(result.verdict) || !isObj(result.result)) return null;
  const verdict = result.verdict;
  const plain = obj(result.plain);
  const stat = obj(result.stat);
  const kind = stat.kind === "file" || stat.kind === "folder" || stat.kind === "other" ? stat.kind : null;
  const snap = obj(result.snapshot);
  const mtime = typeof stat.mtime === "string" && !Number.isNaN(Date.parse(stat.mtime)) ? stat.mtime : null;
  const created = typeof snap.created_at === "string" && !Number.isNaN(Date.parse(snap.created_at)) ? snap.created_at : null;
  const known = obj(result.result).status === "classified";
  const commands = [
    ...list(result.views).map((v) => {
      const argv = list(obj(v).argv).filter((a): a is string => typeof a === "string");
      return { does: text(obj(v).does) ?? "", command: argv.length ? visible(["battlehoned", ...argv].join(" ").slice(0, 600)) : "" };
    }),
    ...list(result.hints).map((h) => ({ does: text(obj(h).does) ?? "", command: text(obj(h).command) ?? "" })),
  ].filter((c) => c.command !== "");
  return {
    path,
    what: known ? text(plain.what) : null,
    writtenBy: known ? text(plain.written_by) : null,
    kind,
    size: typeof stat.size === "number" && Number.isFinite(stat.size) ? stat.size : null,
    changed: mtime,
    absent: result.absent === true,
    may: text(verdict.label, 120),
    mayWords: text(verdict.words),
    backup: snap.holds === true ? { created, differs: snap.differs === true } : null,
    commands: commands.slice(0, 20),
    candidates: list(result.candidates)
      .map((c) => text(obj(c).path))
      .filter((p): p is string => p !== null)
      .slice(0, 20),
  };
}
