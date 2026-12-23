/**
 * The character's Today extras (M27-09): the note and saved links `char gear`
 * carries, the commands and plan bodies that change them, and the characters
 * `char kept` finds only in a backup. Pure functions (client-safe): nothing
 * here reads a file or the network, and nothing parses a game file.
 */

import { BATTLEHONED } from "./command";
import { arr, linkUrl, nsToIso, num, rec, recs, str } from "./character";
import { planCharacter } from "./plans";
import { copySafe, visible, visibleLines } from "./safetext";

/** `notestore.MAX_NOTE_CHARS`: the longest note `char note set` takes. */
export const NOTE_MAX = 2000;
export const ADDRESS_MAX = 2000;

/** Which character a command or plan is for, from `char gear`. */
export interface Target {
  /** `<realm folder>/<character folder>`, raw. */
  character: string;
  /** The flavor folder, raw, or null when the report names none. */
  flavor: string | null;
}

export interface SavedLink {
  /** The site's key and the address's kind, as `char link forget` takes them; raw. */
  site: string;
  kind: string;
  siteName: string;
  label: string;
  /** An https address, or null: then the row shows no link. */
  url: string | null;
  savedAt: string | null;
}

export interface NoteView {
  target: Target | null;
  /** The note shown (unsafe characters as codes), or null. */
  text: string | null;
  /** The note as saved, for the edit box; "" when it could not be copied. */
  draft: string;
  savedAt: string | null;
  /** Why the note could not be read, in the report's words. */
  absent: string | null;
  links: SavedLink[];
}

function iso(v: unknown): string | null {
  const s = str(v);
  return s && !Number.isNaN(Date.parse(s)) ? s : null;
}

export function httpsUrl(v: unknown): string | null {
  const u = linkUrl({ url: v });
  return u?.startsWith("https:") ? u : null;
}

export function noteView(gear: unknown): NoteView {
  const g = rec(gear);
  const character = planCharacter(str(g.character));
  const flavor = str(g.flavor_folder);
  const today = rec(g.today);
  const note = rec(today.note);
  const raw = str(note.text);
  return {
    target: character ? { character, flavor: flavor || null } : null,
    text: raw ? visibleLines(raw) : null,
    draft: raw && copySafe(raw, { allowNewlines: true }) ? raw : "",
    savedAt: iso(note.saved_at),
    absent: today.note_absent ? visible(str(today.note_absent) ?? "") || null : null,
    links: recs(g.saved_links).map((l) => ({
      site: str(l.site) ?? "",
      kind: str(l.kind) ?? "",
      siteName: visible(str(l.site_name) ?? str(l.site) ?? "Saved address"),
      label: visible(str(l.label) ?? ""),
      url: httpsUrl(l.url),
      savedAt: iso(l.saved_at),
    })),
  };
}

// ─── commands ────────────────────────────────────────────────────────────────

function charWords(group: "note" | "link", verb: string, t: Target): string[] {
  return [
    ...BATTLEHONED,
    "char",
    group,
    verb,
    `--character=${t.character}`,
    ...(t.flavor ? [`--flavor=${t.flavor}`] : []),
  ];
}

export function noteSetWords(t: Target, text: string): string[] {
  return [...charWords("note", "set", t), "--", text];
}

export function noteClearWords(t: Target): string[] {
  return charWords("note", "clear", t);
}

export function linkSetWords(t: Target, address: string): string[] {
  return [...charWords("link", "set", t), "--", address];
}

export function linkForgetWords(t: Target, site: string, kind: string): string[] {
  return [...charWords("link", "forget", t), `--site=${site}`, `--kind=${kind}`];
}

// ─── plan bodies ─────────────────────────────────────────────────────────────
//
// The `note` and `link` plan kinds are M27-10's, so no generated type exists
// yet and `PlanAction` shows the command alone. These shapes are a proposal
// for it; M27-10 must match them or change them here.

/** `text: null` removes the note. */
export function notePlanBody(t: Target, text: string | null): { character: string; text: string | null } | null {
  if (text !== null && (text.trim() === "" || text.length > NOTE_MAX)) return null;
  return { character: t.character, text };
}

export function linkSetBody(t: Target, address: string): { character: string; address: string } | null {
  if (!httpsUrl(address) && !/^[A-Za-z0-9]{8,32}$/.test(address)) return null;
  return address.length <= ADDRESS_MAX && copySafe(address) ? { character: t.character, address } : null;
}

export function linkForgetBody(
  t: Target,
  site: string,
  kind: string,
): { character: string; forget: { site: string; kind: string } } | null {
  return site && kind ? { character: t.character, forget: { site, kind } } : null;
}

// ─── kept only in a backup ───────────────────────────────────────────────────

export interface KeptRow {
  key: string;
  name: string;
  level: number | null;
  className: string | null;
  /** When the game saved the newest copy a snapshot holds. */
  savedAt: string | null;
  /** When that snapshot was taken. */
  backedUpAt: string | null;
  snapshots: number | null;
  folderPresent: boolean;
  error: string | null;
}

/** Whether a body is shaped like `char kept`'s report. */
export function isKeptBody(body: Record<string, unknown>): boolean {
  return Array.isArray(body.kept);
}

export function keptRows(body: unknown): KeptRow[] {
  return arr(rec(body).kept).map((row, i) => {
    const r = rec(row);
    const classFile = str(r.class_file);
    const className =
      str(r.class_name) ?? (classFile ? classFile.slice(0, 1) + classFile.slice(1).toLowerCase() : null);
    return {
      key: `${i}-${str(r.label) ?? ""}`,
      name: visible(str(r.game_name) || str(r.folder_name) || str(r.label) || "Unnamed character"),
      level: num(r.level),
      className: className ? visible(className) : null,
      savedAt: nsToIso(r.mtime_ns),
      backedUpAt: iso(r.created_at),
      snapshots: num(r.snapshots_holding),
      folderPresent: r.folder_present === true,
      error: r.error ? visible(str(r.error) ?? "") || null : null,
    };
  });
}
