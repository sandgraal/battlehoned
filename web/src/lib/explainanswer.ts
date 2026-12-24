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

export interface ExplainCommand {
  does: string;
  /** As the computer quoted it for its own shell: what Copy takes. */
  command: string;
  /** Why it cannot be copied as it is, or undefined. */
  refused: string | undefined;
}

export interface ExplainAnswer {
  path: string;
  /** Null when battlehoned has no description of the path. */
  what: string | null;
  writtenBy: string | null;
  kind: "file" | "folder" | "other" | null;
  size: number | null;
  changed: string | null;
  absent: boolean;
  /** Whether battlehoned may edit it, as one plain sentence. */
  may: string;
  /** The newest backup that holds the file. */
  backup: { created: string | null; differs: boolean } | null;
  commands: ExplainCommand[];
  /** Paths the name may have meant, when nothing is at this one. */
  candidates: string[];
}

/** The longest command shown; a longer one is left out, never cut. */
const COMMAND_MAX = 4000;
/** What the computer puts where it took a private part out (`<ACCOUNT>`, `<install>`). */
const TAKEN_OUT = /<[A-Za-z_-]+>/;
export const TAKEN_OUT_WORDS =
  "your computer left a private part out (the words in < >). Put yours there before you run it.";

/**
 * The verdict as a sentence a player reads: no level code, no name of a table
 * of ours. "Yes" only for a file the answer says can be written back
 * (`restorable`); anything not known here is left alone, never a yes.
 */
function maySentence(verdict: Record<string, unknown>, folder: boolean): string {
  if (verdict.link === true) return "No: it is a link, and battlehoned does not follow links.";
  if (folder || verdict.level === "folder") return "Judged file by file.";
  if (verdict.placeholder === true || verdict.level === "no") return "No: battlehoned never changes it.";
  if (verdict.level === "gate" && verdict.restorable === false) {
    return "No: battlehoned does not write a file with this name or in this place.";
  }
  if (verdict.level === "gate" && verdict.restorable === true) {
    const but =
      verdict.server_may_replace === true
        ? "; the game's server may replace it at your next login"
        : verdict.sync_may_restore === true
          ? "; the CurseForge app may write its own copy over it"
          : "";
    return `Yes, with the game closed and a backup taken first${but}.`;
  }
  if (verdict.level === "not_applicable") return "battlehoned does not use it.";
  return "battlehoned leaves this one alone.";
}

/** The commands the computer quoted for its shell (its `hints`), each once. */
function commandsOf(hints: unknown): ExplainCommand[] {
  return list(hints)
    .flatMap((h): ExplainCommand[] => {
      const command = obj(h).command;
      if (typeof command !== "string" || command === "" || command.length > COMMAND_MAX) return [];
      return [{ does: text(obj(h).does) ?? "", command, refused: TAKEN_OUT.test(command) ? TAKEN_OUT_WORDS : undefined }];
    })
    .slice(0, 20);
}

/** The answer's fields; null when the result is not an `explain` report. */
export function explainAnswer(result: Record<string, unknown>): ExplainAnswer | null {
  const path = text(result.query);
  if (path === null || !isObj(result.verdict) || !isObj(result.result)) return null;
  const plain = obj(result.plain);
  const stat = obj(result.stat);
  const kind = stat.kind === "file" || stat.kind === "folder" || stat.kind === "other" ? stat.kind : null;
  const snap = obj(result.snapshot);
  const mtime = typeof stat.mtime === "string" && !Number.isNaN(Date.parse(stat.mtime)) ? stat.mtime : null;
  const created = typeof snap.created_at === "string" && !Number.isNaN(Date.parse(snap.created_at)) ? snap.created_at : null;
  const known = obj(result.result).status === "classified";
  return {
    path,
    what: known ? text(plain.what) : null,
    writtenBy: known ? text(plain.written_by) : null,
    kind,
    size: typeof stat.size === "number" && Number.isFinite(stat.size) ? stat.size : null,
    changed: mtime,
    absent: result.absent === true,
    may: maySentence(result.verdict, kind === "folder"),
    backup: snap.holds === true ? { created, differs: snap.differs === true } : null,
    commands: commandsOf(result.hints),
    candidates: list(result.candidates)
      .map((c) => text(obj(c).path))
      .filter((p): p is string => p !== null)
      .slice(0, 20),
  };
}
