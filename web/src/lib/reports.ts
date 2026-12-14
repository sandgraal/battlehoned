/**
 * The synced reports the character page reads (M26-12). The kinds, the row
 * shape and the report types are M26-11's, generated from the Pydantic
 * models into `src/generated/reports.ts`; this module only picks the kinds
 * the page draws and checks a body before a mapper reads it.
 *
 * `char twink` is not in the generated kinds yet (M26-11 adds it); until it
 * is, its type is the local `CharTwinkReport` below, typed for only the
 * fields the page reads. When the generated one lands, that interface
 * becomes a re-export.
 */

import type {
  CharGearReport,
  CharHistoryReport,
  CharSimcReport,
  CharSpellsReport,
  ReportKind as SyncedKind,
  TalentsCharReport,
} from "@/generated/reports";

export type {
  CharGearReport,
  CharHistoryReport,
  CharSimcReport,
  CharSpellsReport,
  TalentsCharReport,
} from "@/generated/reports";

/** The kinds the character page draws, as the command is typed after `wowlab`. */
export const PAGE_KINDS = [
  "char gear",
  "char twink",
  "talents char",
  "char spells",
  "char simc",
  "char history",
] as const;

export type PageKind = (typeof PAGE_KINDS)[number];

// Every page kind but `char twink` is one M26-11 syncs; this fails to
// compile if a kind is renamed there.
type Synced = Exclude<PageKind, "char twink">;
export const PAGE_KINDS_ARE_SYNCED: Synced extends SyncedKind ? true : never = true;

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

// ─── char twink (local until M26-11 generates it) ────────────────────────────

export interface TwinkStat {
  stat: number;
  name: string;
  amount: number;
}

export interface TwinkItem {
  item_id: number;
  name: string;
  quality: number | null;
  item_level: number | null;
  required_level: number | null;
  score: number | null;
  stats: TwinkStat[];
  wowhead: string | null;
  source: string | null;
  icon: string | null;
  worn?: boolean;
}

export interface TwinkSlot {
  slot: number;
  slot_name: string;
  worn: TwinkItem | null;
  candidates: TwinkItem[];
  gap: number | null;
  gap_words: string | null;
  /** "better", "not_scored", … as the report words it. */
  verdict: string | null;
}

export interface CharTwinkReport {
  character: string;
  mtime_ns: number;
  twink: {
    bracket: number;
    brackets: number[];
    level: number | null;
    class_file: string | null;
    weights_name: string | null;
    tables_build: string | null;
    slots: TwinkSlot[];
    planner: string | null;
    planner_absent: string | null;
    words: string | null;
    notes: string[];
  };
}

export interface ReportBodies {
  "char gear": CharGearReport;
  "char twink": CharTwinkReport;
  "talents char": TalentsCharReport;
  "char spells": CharSpellsReport;
  "char simc": CharSimcReport;
  "char history": CharHistoryReport;
}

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
};

const NESTED: Partial<Record<PageKind, (b: Record<string, unknown>) => boolean>> = {
  "char gear": (b) => {
    const today = b.today as Record<string, unknown> | null;
    return today === null || (Array.isArray(today.professions) || today.professions === null);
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
