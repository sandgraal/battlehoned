/**
 * The synced reports the character page reads (M26-12). The kinds, the row
 * shape and the report types are M26-11's, generated from the Pydantic
 * models into `src/generated/reports.ts`; this module only picks the kinds
 * the page draws and checks a body before a mapper reads it.
 */

import type { ReportBodies as SyncedBodies, ReportKind as SyncedKind } from "@/generated/reports";

export type {
  BindsCoachReport,
  BindsReport,
  CharBindsReport,
  CharGearReport,
  CharHistoryReport,
  CharSimcReport,
  CharSpellsReport,
  CharTwinkReport,
  MacrosCheckReport,
  MacrosReport,
  TalentsCharReport,
} from "@/generated/reports";

/**
 * The kinds the character's pages draw, as the command is typed after
 * `wowlab`: the character page (M26-12), then its Keybinds page (M26-13).
 */
export const PAGE_KINDS = [
  "char gear",
  "char twink",
  "talents char",
  "char spells",
  "char simc",
  "char history",
  "binds list",
  "binds coach",
  "macros list",
  "macros check",
  "char binds",
] as const;

export type PageKind = (typeof PAGE_KINDS)[number];

// Every page kind is one M26-11 syncs; this fails to compile if a kind is
// renamed there.
export const PAGE_KINDS_ARE_SYNCED: PageKind extends SyncedKind ? true : never = true;

export function isPageKind(s: string): s is PageKind {
  return (PAGE_KINDS as readonly string[]).includes(s);
}

/** A kind as an id fragment: "char gear" → "char-gear". */
export function kindSlug(kind: PageKind): string {
  return kind.replace(/\s+/g, "-");
}

/** One row of the `reports` table, as the page reads it (M26-11). */
export interface SyncedReport<T = unknown> {
  kind: PageKind;
  /** ISO 8601: when the companion sent it. */
  synced_at: string;
  /** A digest of the report model's schema: 16 hex digits. */
  schema_version: string | null;
  body: T;
}

/** Each page kind's report body: what the command prints with --json. */
export type ReportBodies = Pick<SyncedBodies, PageKind>;

/** The reports synced for one character; a kind not synced yet is absent. */
export type CharacterReports = { [K in PageKind]?: SyncedReport<ReportBodies[K]> };

// ─── the shape check ─────────────────────────────────────────────────────────

type Want = "array" | "object" | "object?" | "string" | "string?" | "number" | "number?" | "any";

/**
 * Every top-level field a mapper reads, and what it must be. The mappers
 * also read inside these; a body wrong there is caught where the page maps
 * it (`attempt` in character.ts) and shown as unreadable too.
 */
const FIELDS: Record<PageKind, Record<string, Want>> = {
  "char gear": {
    character: "string",
    mtime_ns: "number",
    identity: "object",
    names: "object",
    average: "object",
    slots: "array",
    empty_slots: "array",
    item_icons: "array",
    item_links: "array",
    saved_links: "array",
    level: "number?",
    first_name: "string?",
    second_name: "string?",
    folder_name: "string?",
    game_name: "string?",
    region: "string?",
    icons_absent: "string?",
    today: "object?",
    talents: "object",
    links: "object",
    purist: "object",
    dressing: "object",
  },
  "char twink": { character: "string", twink: "object" },
  "talents char": {
    character: "string",
    tables_missing: "array",
    remarks: "array",
    tree: "object?",
    plan: "object?",
    loadout: "string?",
    loadout_words: "string?",
  },
  "char spells": {
    spells: "array",
    skill_lines: "array",
    no_key: "array",
    may_be_via_macro: "array",
    absent: "string?",
    keys_absent: "string?",
  },
  "char simc": { character: "string", profile: "object" },
  "char history": { character: "string", rows: "array", item_icons: "array" },
  // `intent` (M25-34) is left out of the check: a report from before it has none.
  "char binds": { keys: "array", character: "string?", account: "string" },
  "binds list": { scope: "string", bindings: "array", notes: "array", character: "string?", account: "string?", file: "string?" },
  "binds coach": {
    account: "string",
    character: "string?",
    record_error: "string?",
    log: "object",
    spells: "array",
    frequent_on_high_cost: "array",
    cast_without_bind: "array",
    on_unfollowed_page: "array",
    bound_never_cast: "array",
    cannot_judge: "array",
    caveats: "array",
    duplicate_keys: "array",
    movement_conflicts: "array",
    modifier_overload: "array",
    layout_cannot_judge: "string?",
    notes: "array",
  },
  "macros list": { scope: "string", macros: "array", notes: "array", character: "string?", account: "string?", file: "string?" },
  "macros check": {
    account: "string",
    character: "string?",
    record_error: "string?",
    length_limit: "number",
    files: "array",
    macros: "array",
    findings: "array",
    cannot_judge: "array",
    on_no_bar_at_least: "number?",
    notes: "array",
  },
};

const NESTED: Partial<Record<PageKind, (b: Record<string, unknown>) => boolean>> = {
  "char gear": (b) => {
    // `today` missing reads as null: an older report, or one that holds none.
    const today = b.today as Record<string, unknown> | null | undefined;
    if (today === null || today === undefined) return true;
    return Array.isArray(today.professions) || today.professions === null || today.professions === undefined;
  },
  "char twink": (b) => {
    const t = b.twink as Record<string, unknown>;
    return Array.isArray(t.slots) && Array.isArray(t.brackets) && Array.isArray(t.notes) && typeof t.bracket === "number";
  },
  "char simc": (b) => {
    const p = b.profile as Record<string, unknown>;
    return typeof p.text === "string" && Array.isArray(p.left_out);
  },
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function fits(v: unknown, want: Want): boolean {
  switch (want) {
    case "array":
      return Array.isArray(v);
    case "object":
      return isRecord(v);
    case "object?":
      return v === null || v === undefined || isRecord(v);
    case "string":
      return typeof v === "string";
    case "string?":
      return v === null || v === undefined || typeof v === "string";
    case "number":
      return typeof v === "number";
    case "number?":
      return v === null || v === undefined || typeof v === "number";
    case "any":
      return true;
  }
}

/**
 * The report as its kind, or null when the body lacks what the page reads.
 * A report that is not the shape is shown as unreadable, never guessed at.
 */
export function readReport<K extends PageKind>(kind: K, body: unknown): ReportBodies[K] | null {
  if (!isRecord(body)) return null;
  for (const [key, want] of Object.entries(FIELDS[kind])) {
    if (!fits(body[key], want)) return null;
  }
  const nested = NESTED[kind];
  if (nested && !nested(body)) return null;
  return body as unknown as ReportBodies[K];
}
