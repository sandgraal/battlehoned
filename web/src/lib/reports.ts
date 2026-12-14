/**
 * The synced `--json` reports the character page reads (M26-12), typed for
 * only the fields the page uses.
 *
 * Interim: M26-11 generates the full types from the report Pydantic models
 * into `src/generated/reports.ts`. When it lands, each interface below is
 * replaced by a re-export of the generated one, e.g.
 * `export type { CharGearReport } from "@/generated/reports";`, and the
 * mappers in `character.ts` stay as they are.
 *
 * A report kind is the command's words joined by "-": `char gear` is
 * `char-gear`, `talents char` is `talents-char`.
 */

export const REPORT_KINDS = [
  "char-gear",
  "char-twink",
  "talents-char",
  "char-spells",
  "char-simc",
  "char-history",
] as const;

export type ReportKind = (typeof REPORT_KINDS)[number];

export function isReportKind(s: string): s is ReportKind {
  return (REPORT_KINDS as readonly string[]).includes(s);
}

/** One row of the `reports` table, as the page reads it. */
export interface SyncedReport<T = unknown> {
  kind: ReportKind;
  /** ISO 8601: when the companion sent it. */
  synced_at: string;
  schema_version: number | null;
  body: T;
}

// ─── shared ──────────────────────────────────────────────────────────────────

export interface SiteLink {
  link: string;
  site: string;
  site_name: string;
  label: string;
  url?: string | null;
  why?: string | null;
}

// ─── char gear ───────────────────────────────────────────────────────────────

export interface GearSlot {
  slot: number;
  slot_name: string;
  item_id: number | null;
  name: string | null;
  /** "Poor", "Common", "Uncommon", "Rare", "Epic", … */
  quality: string | null;
  item_level: number | null;
  enchant_id: number | null;
  bonus_ids: number[];
}

export interface Profession {
  skill_line: number;
  name: string | null;
  rank: number;
  max_rank: number;
  to_cap: number | null;
}

export interface CharGearReport {
  character: string;
  mtime_ns: number;
  level: number | null;
  level_absent: string | null;
  identity: {
    race_id: number | null;
    class_id: number | null;
    class_file: string | null;
  };
  names: {
    build: string | null;
    spec: string | null;
    race: string | null;
    class_name: string | null;
  };
  average: {
    equipped: number | null;
    overall: number | null;
    pvp: number | null;
    absent: string | null;
  };
  slots: GearSlot[];
  empty_slots: { slot: number; slot_name: string }[];
  first_name: string | null;
  second_name: string | null;
  folder_name: string | null;
  game_name: string | null;
  region: string | null;
  item_icons: { slot: number; url: string }[];
  icons_absent: string | null;
  today: {
    saved_ns: number | null;
    rested_absent: string | null;
    bags: unknown;
    bags_absent: string | null;
    professions: Profession[];
    professions_absent: string | null;
    note: { text: string; saved_at: string } | null;
    note_absent: string | null;
  } | null;
  talents: {
    link: SiteLink | null;
    ranks: string | null;
    tables_build: string | null;
    record_build: string | null;
    table_note: string | null;
  } | null;
  links: {
    profiles: SiteLink[];
    guild: string | null;
    guild_absent: string | null;
    guild_link: SiteLink | null;
  } | null;
  item_links: { slot: number; link: SiteLink }[];
  purist: SiteLink | null;
  dressing: { url: string; site: string; note: string } | null;
  saved_links: { site: string; kind?: string; url: string; label?: string }[];
  notes: string[];
}

// ─── char twink ──────────────────────────────────────────────────────────────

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
  binds_on_pickup?: boolean;
  score_gain?: number | null;
}

export interface TwinkSlot {
  slot: number;
  slot_name: string;
  worn: TwinkItem | null;
  candidates: TwinkItem[];
  gap: number | null;
  gap_words: string | null;
  /** "better", "best", "none", … as the report words it. */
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

// ─── talents char ────────────────────────────────────────────────────────────

export interface TalentNode {
  id: number;
  name: string | null;
  classic: string | null;
  row: number | null;
  pos_x: number;
  pos_y: number;
  entries: { id: number; max_ranks: number; spell_id: number | null; name: string | null }[];
  before: number[];
}

export interface TalentsCharReport {
  character: string;
  mtime_ns: number;
  level: number | null;
  class_name: string | null;
  loadout: string | null;
  loadout_absent: string | null;
  loadout_words: string | null;
  build: string | null;
  recorded_client_build: string | null;
  tables_missing: string[];
  tree: {
    classic_trees: { label: string; nodes: number }[];
    nodes: TalentNode[];
    edges: { left: number; right: number }[];
  } | null;
  plan: {
    spent: number;
    pool: number | null;
    classic_points: { label: string; spent: number }[];
    nodes: { node: number; name: string | null; rank: number; max_ranks: number }[];
  } | null;
  remarks: string[];
}

// ─── char spells ─────────────────────────────────────────────────────────────

export interface SpellRow {
  slot: number;
  skill_line: number;
  type: string;
  spell_id: number | null;
  name: string | null;
  subtext: string | null;
  passive: boolean;
  off_spec: boolean;
  icon: string | null;
  link: SiteLink | null;
  action_slots: number[];
  keys: { key: string; slot: number | null; through_macro: boolean; direct: boolean }[];
  macro_keys: { key: string; macro: string; slot: number | null }[];
  rank_has_key: boolean;
}

export interface CharSpellsReport {
  character: string;
  record_mtime_ns: number | null;
  absent: string | null;
  skill_lines: { index: number; offset: number; count: number; hidden: boolean }[];
  spells: SpellRow[];
  no_key: number[];
  may_be_via_macro: number[];
  icons_absent: string | null;
  keys_absent: string | null;
  notes: string[];
}

// ─── char simc ───────────────────────────────────────────────────────────────

export interface CharSimcReport {
  character: string;
  mtime_ns: number;
  profile: {
    text: string;
    name: string | null;
    left_out: unknown[];
    record_build: string | null;
    data_build: string | null;
    source_repository: string | null;
    note: string | null;
  } | null;
  notes: string[];
}

// ─── char history ────────────────────────────────────────────────────────────

export interface HistoryItem {
  name: string | null;
  item_id: number | null;
  item_level: number | null;
}

export interface HistoryRow {
  saved_at_ns: number;
  live: boolean;
  level: number | null;
  item_level: number | null;
  spec_name: string | null;
  changed_from_ns: number | null;
  gear_changes: {
    slot: number;
    slot_name: string;
    before: HistoryItem | null;
    after: HistoryItem | null;
    differs: string[];
  }[];
  profession_changes: {
    skill_line: number;
    name: string | null;
    before: number | null;
    after: number | null;
    max_before: number | null;
    max_after: number | null;
  }[];
  talents_changed: boolean | null;
  spec_changed_from_name: string | null;
}

export interface CharHistoryReport {
  character: string;
  rows: HistoryRow[];
  item_icons: { item_id: number; url: string }[];
  notes: string[];
}

export interface ReportBodies {
  "char-gear": CharGearReport;
  "char-twink": CharTwinkReport;
  "talents-char": TalentsCharReport;
  "char-spells": CharSpellsReport;
  "char-simc": CharSimcReport;
  "char-history": CharHistoryReport;
}

/** The reports synced for one character; a kind not synced yet is absent. */
export type CharacterReports = { [K in ReportKind]?: SyncedReport<ReportBodies[K]> };

// ─── a light shape check ─────────────────────────────────────────────────────

/** The keys each kind must carry for the page to read it. */
const REQUIRED: Record<ReportKind, readonly string[]> = {
  "char-gear": ["character", "slots", "empty_slots", "identity", "names", "average"],
  "char-twink": ["character", "twink"],
  "talents-char": ["character", "tables_missing", "remarks"],
  "char-spells": ["character", "spells", "skill_lines"],
  "char-simc": ["character", "profile"],
  "char-history": ["character", "rows"],
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * The report as its kind, or null when the body lacks what the page reads.
 * A report that is not the shape is shown as unreadable, never guessed at.
 */
export function readReport<K extends ReportKind>(kind: K, body: unknown): ReportBodies[K] | null {
  if (!isRecord(body)) return null;
  for (const key of REQUIRED[kind]) if (!(key in body)) return null;
  if (kind === "char-gear" && !Array.isArray(body.slots)) return null;
  if (kind === "char-spells" && !Array.isArray(body.spells)) return null;
  if (kind === "char-history" && !Array.isArray(body.rows)) return null;
  if (kind === "char-twink" && !(isRecord(body.twink) && Array.isArray(body.twink.slots))) return null;
  return body as unknown as ReportBodies[K];
}
