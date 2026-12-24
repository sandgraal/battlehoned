/**
 * Readiness for a looked-up character (M26-22, ADR-0050 decision 4).
 *
 * A lookup has the character's gear from Blizzard but none of the game
 * tables that pick a bracket's best items. `src/generated/twink-best/`
 * carries them: `scripts/gen_web_twink.py` runs the local `char twink` over
 * recorded wago.tools game tables (build-keyed, L5) and writes, per build,
 * class, race and weight set, each bracket slot's best items and a score for
 * every weapon and armour piece of those tables, in files a request reads
 * only in part (`twinkTable.ts`). Never edit them by hand.
 *
 * This module sets the looked-up gear against that table in the shape of a
 * synced `char twink` report and hands it to the same `readinessView` the
 * synced readiness page uses, so both pages count the same way. It compares a
 * slot by `twink.build_panel`'s rules: a slot's gap is the best item's score
 * less the worn item's; a two-handed weapon is set against the main hand and
 * off hand together, and while one is worn an off hand is not a gain; behind
 * an off hand that is not scored a two-hander's gain is not known; no trinket
 * is a gain over a worn one with no counted stat; an empty slot, or a worn
 * item that needs a level above the bracket's, counts as nothing; a worn item
 * the table cannot score is listed as not scored, with why, and left out of the
 * percentage. Unlike `build_panel`, it cannot tell which side a quest or vendor item
 * belongs to, so it leaves none out for that, and it gives no per-stat
 * comparison. Nothing is guessed: an item the table does not hold, a
 * random-suffix item whose suffix Blizzard did not name, and a class, race or
 * bracket the table has no lists for are all said in words.
 *
 * Server-only: the files hold about 13 MB, so only server components import
 * this module, and only the rendered view reaches a page.
 */

import type { LookupItem, LookupView } from "./blizzard";
import { EFFECTS_TOO, EFFECT_WORDS, OFF_HAND_UNSCORED_WORDS, ONE_HAND_WORDS, SLOT_PAIRS, conflicts } from "./character";
import { wowheadItem } from "./links";
import { readinessView, type ReadinessView } from "./readiness";
import { loadTable, tableBracketList } from "./twinkTable";
import type { CharTwinkReport, TwinkCandidate, TwinkSlot, TwinkStat, TwinkWorn } from "@/generated/reports";

// ─── the generated table ─────────────────────────────────────────────────────

export interface TableItem {
  name: string;
  required_level: number;
  score: number | null;
  unscored: string | null;
  stats_from: "game tables" | "hotfix cache" | null;
  stats: TwinkStat[];
  /** Said only of a one-of-a-kind item (`twink`, "One of a kind"). */
  unique?: boolean;
  limit_category?: number;
  /** Bonus list id: the item scored with that suffix (`score`, `stats`), and the suffix's own part. */
  suffixes: Record<
    string,
    { name: string | null; score: number | null; suffix_score: number; stats: TwinkStat[]; suffix_stats: TwinkStat[] }
  >;
}

export interface TableBracket {
  planner: string | null;
  planner_absent: string | null;
  slots: { slot: number; slot_name: string | null; candidates: TwinkCandidate[] }[];
}

export interface TableScope {
  class_file: string;
  class_id: number;
  race_id: number;
  class_word: string;
  race_word: string;
  weights_name: string;
  weight_sets: string[];
  weights: Record<string, number>;
  /** Every bracket the build has lists for this class; `brackets` holds the ones loaded. */
  available: number[];
  brackets: Record<string, TableBracket>;
  items: Record<string, TableItem>;
  /** The looked-up item ids that are two-handed weapons. */
  two_hand: number[];
}

export interface BestTable {
  brackets: number[];
  top: number;
  notes: string[];
  builds: Record<string, { recorded: string; scopes: TableScope[] }>;
  /** The classes the tables have lists for, in the planner's words. */
  has: string[];
  /** Whether any build lists this class, and whether any lists this race (for the words of a gap). */
  classKnown: boolean;
  raceKnown: boolean;
  /** A list file could not be read: said as "no lists right now". */
  unreadable: boolean;
}

// ─── Blizzard's slots ────────────────────────────────────────────────────────

/**
 * Blizzard's profile API names each equipment slot by a `slot.type` word;
 * these are the client's slot numbers `char twink` uses (the local slot
 * table: 1 Head … 19 Tabard). A word not listed here is not set against any
 * slot.
 */
export const BLIZZARD_SLOT: Readonly<Record<string, number>> = {
  HEAD: 1,
  NECK: 2,
  SHOULDER: 3,
  SHIRT: 4,
  CHEST: 5,
  WAIST: 6,
  LEGS: 7,
  FEET: 8,
  WRIST: 9,
  HANDS: 10,
  FINGER_1: 11,
  FINGER_2: 12,
  TRINKET_1: 13,
  TRINKET_2: 14,
  BACK: 15,
  MAIN_HAND: 16,
  OFF_HAND: 17,
  RANGED: 18,
  TABARD: 19,
};

// ─── what the lookup shows ───────────────────────────────────────────────────

export interface LookupReadinessReady {
  status: "ready";
  view: ReadinessView;
  bracket: number;
  /** Brackets the table has lists for, for this character's class and race. */
  brackets: number[];
  /** "asked" when the visitor picked it, else from the character's level. */
  bracketFrom: "asked" | "level" | "first" | "last";
  build: string;
  /** Where the table's game tables came from, in the generator's words. */
  recorded: string;
  /** Whom the table's lists are for: "undead warlock, affliction weights". */
  scopeWords: string;
}

export interface LookupReadinessMissing {
  status: "missing";
  /** Why there is no readiness, in this site's words. */
  reason: string;
  bracket: number | null;
  /** Brackets the table does have for this character, to offer instead. */
  brackets: number[];
}

export type LookupReadiness = LookupReadinessReady | LookupReadinessMissing;

const UNSCORED = {
  noId: "Blizzard did not return the item's id",
  notInTable: "the public game data has no stats for this item",
  noSuffix: "Blizzard did not say which random suffix it has",
} as const;

const SOURCES_ABSENT =
  "the site's best-item table does not say where items come from; the battlehoned app on your computer reads that from the QuestieDB addon";

/** "1.60.1.70888" before "1.60.1.71037": by each dotted part as a number. */
export function newerFirst(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** The bracket a character of `level` twinks at: `twink.default_bracket`'s rule. */
export function defaultBracket(
  brackets: readonly number[],
  level: number | null,
): { bracket: number; from: "level" | "first" | "last" } | null {
  const first = brackets[0];
  const last = brackets[brackets.length - 1];
  if (first === undefined || last === undefined) return null;
  if (level === null) return { bracket: first, from: "first" };
  for (const cap of brackets) if (level <= cap) return { bracket: cap, from: "level" };
  return { bracket: last, from: "last" };
}

/** A bracket the visitor asked for: one of the table's brackets, else null. */
export function parseBracket(v: unknown, brackets: readonly number[] = tableBracketList()): number | null {
  if (typeof v !== "string" || !/^[0-9]{1,4}$/.test(v)) return null;
  const n = Number(v);
  return brackets.includes(n) ? n : null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function worn(item: LookupItem, scope: TableScope, bracket: number): TwinkWorn {
  const base: TwinkWorn = {
    item_id: item.itemId,
    name: item.name ?? "Unnamed item",
    suffix: null,
    score: null,
    unscored: null,
    stats: [],
    required_level: null,
    above_cap: false,
    wowhead: item.wowhead ?? wowheadItem(item.itemId),
    stats_from: null,
    from_suffix: false,
    icon: null,
    source: null,
    sources: [],
    source_counts: {},
    // Forever's replies carry no item level: missing, never filled in from the table.
    item_level: item.itemLevel,
    unique: false,
    limit_category: 0,
  };
  if (item.itemId === null) return { ...base, unscored: UNSCORED.noId };
  const t = scope.items[String(item.itemId)];
  if (t === undefined) return { ...base, unscored: UNSCORED.notInTable };
  const known = {
    ...base,
    name: item.name ?? t.name,
    required_level: t.required_level,
    above_cap: t.required_level > bracket,
    stats_from: t.stats_from,
    unique: t.unique === true,
    limit_category: t.limit_category ?? 0,
  };
  const suffixIds = Object.keys(t.suffixes);
  if (suffixIds.length > 0) {
    if (item.bonusIds === null) return { ...known, unscored: UNSCORED.noSuffix };
    const id = item.bonusIds.find((b) => String(b) in t.suffixes);
    if (id !== undefined) {
      const s = t.suffixes[String(id)];
      if (s) {
        return {
          ...known,
          suffix: { id, name: s.name, score: s.suffix_score, stats: s.suffix_stats },
          score: s.score,
          stats: s.stats,
          unscored: null,
        };
      }
    }
    // Blizzard named the item's bonus lists and none is a suffix: its own stats, as the local tool scores a link with none.
  }
  return { ...known, score: t.score, unscored: t.unscored, stats: t.stats };
}

/** `twink._gap_words`, word for word. `offHand`: the worn off hand a two-handed `best` is also set against. */
function gapWords(best: TwinkCandidate | null, w: TwinkWorn | null, gap: number | null, offHand: TwinkWorn | null): string {
  if (best === null) return "no candidate in the game tables for this slot";
  if (w !== null && w.above_cap) {
    return `the worn item needs a level above this bracket's, so it counts as nothing; the best candidate scores ${best.score}`;
  }
  if (w === null && offHand === null) return `the slot is empty; the best candidate scores ${best.score}`;
  if (gap === null) return "the worn item is not scored, so the gap is not known";
  if (gap <= 0) {
    return offHand !== null
      ? "your main hand and off hand together are as good as any candidate, or better"
      : "the worn item is as good as the best candidate, or better";
  }
  return `the best candidate scores ${gap} more${offHand !== null ? " than your main hand and off hand together" : ""}`;
}

const MAIN_HAND = 16;
const OFF_HAND = 17;
const TRINKETS: readonly number[] = [13, 14];

/** `twink._gain`: what a score adds over everything it replaces; unknown when one of them is not scored. */
function gainOver(score: number, replaced: readonly TwinkWorn[]): number | null {
  let total = 0;
  for (const w of replaced) {
    if (w.score === null) return null;
    total += w.score;
  }
  return round2(score - total);
}

/** The worn item the candidates are set against: none when it needs a level above the bracket's. */
function usable(w: TwinkWorn | null): TwinkWorn | null {
  return w !== null && !w.above_cap ? w : null;
}

/** `build_panel`'s slot: the list ranked by what each item adds, then cut to `top`. */
function slotOf(
  s: TableBracket["slots"][number],
  w: TwinkWorn | null,
  offHand: TwinkWorn | null,
  twoHandWorn: boolean,
): TwinkSlot {
  const against = usable(w);
  const effectOnly = TRINKETS.includes(s.slot) && against !== null && against.score !== null && against.score <= 0;
  const needsOneHand = s.slot === OFF_HAND && twoHandWorn;
  const pair = s.slot === MAIN_HAND ? offHand : null;
  const candidates = s.candidates.map((c): TwinkCandidate => {
    const replaced = against === null ? [] : [against];
    if (c.two_hand && pair !== null) replaced.push(pair);
    return {
      ...c,
      // The table says these only of a one-of-a-kind item, so they may be absent here.
      unique: (c as Partial<TwinkCandidate>).unique ?? false,
      limit_category: (c as Partial<TwinkCandidate>).limit_category ?? 0,
      worn:
        w !== null && w.item_id === c.item_id && (w.suffix?.id ?? null) === (c.suffix?.id ?? null),
      score_gain: effectOnly || needsOneHand ? null : gainOver(c.score, replaced),
      // The site shows no per-stat comparison.
      stat_changes: null,
    };
  });
  const mainKnown = against === null || against.score !== null;
  const twoHandUnknown = pair !== null && pair.score === null && mainKnown && candidates.some((c) => c.two_hand);
  // With the hands compared as a pair, what adds the most comes first (a gain
  // that is not known, last); else by score. The main hand's list holds both
  // one-handed and two-handed weapons; `sharePairs` cuts the lists.
  candidates.sort(
    (a, b) =>
      (pair !== null
        ? Number(a.score_gain === null) - Number(b.score_gain === null) || (b.score_gain ?? 0) - (a.score_gain ?? 0)
        : 0) ||
      b.score - a.score ||
      b.item_level - a.item_level ||
      a.item_id - b.item_id,
  );
  const best = candidates[0] ?? null;
  let gap = best?.score_gain ?? null;
  // No known gain is above 0, but a two-hander, listed or cut, may be one: the
  // worn weapons are not known to be the best.
  const twoHandOpen = twoHandUnknown && best !== null && (gap === null || gap <= 0);
  if (twoHandOpen) gap = null;
  let words: string;
  if (twoHandOpen) words = OFF_HAND_UNSCORED_WORDS;
  else if (best !== null && needsOneHand) words = ONE_HAND_WORDS;
  else if (best !== null && effectOnly) words = EFFECT_WORDS;
  else {
    words = gapWords(best, w, gap, best !== null && best.two_hand ? pair : null);
    if (best !== null && TRINKETS.includes(s.slot) && against !== null) words += EFFECTS_TOO;
  }
  return {
    slot: s.slot,
    slot_name: s.slot_name,
    worn: w,
    candidates,
    gap,
    gap_words: words,
    verdict: verdictOf(best, gap),
  };
}

function verdictOf(best: TwinkCandidate | null, gap: number | null): TwinkSlot["verdict"] {
  return best === null ? "no_candidates" : gap === null ? "not_scored" : gap > 0 ? "better" : "best";
}

const keyed = (c: TwinkCandidate | TwinkWorn) => ({ itemId: c.item_id, unique: c.unique, limitCategory: c.limit_category });

/** `twink._listing`: a slot with its list changed, and the gap that goes with it. */
function listing(s: TwinkSlot, candidates: TwinkCandidate[], offHand: TwinkWorn | null): TwinkSlot {
  const best = candidates[0] ?? null;
  let { gap, gap_words: words } = s;
  if (words !== OFF_HAND_UNSCORED_WORDS && words !== ONE_HAND_WORDS && words !== EFFECT_WORDS) {
    gap = best?.score_gain ?? null;
    const both = s.slot === MAIN_HAND && best?.two_hand ? offHand : null;
    words = gapWords(best, s.worn, gap, both);
    if (best !== null && s.gap_words.endsWith(EFFECTS_TOO)) words += EFFECTS_TOO;
  }
  return { ...s, candidates, gap, gap_words: words, verdict: verdictOf(best, gap) };
}

/** `twink._share_pairs`: a one-of-a-kind item is listed for one slot of a pair, the one it adds more to. */
function sharePairs(slots: TwinkSlot[], offHand: TwinkWorn | null, top: number): TwinkSlot[] {
  const bySlot = new Map(slots.map((s) => [s.slot, s]));
  for (const [first, second] of SLOT_PAIRS) {
    for (const [n, partner] of [[first, second], [second, first]] as const) {
      const s = bySlot.get(n);
      const worn = bySlot.get(partner)?.worn;
      if (!s || !worn) continue;
      const left = s.candidates.filter((c) => !conflicts(keyed(c), keyed(worn)));
      if (left.length !== s.candidates.length) bySlot.set(n, listing(s, left, offHand));
    }
    let a = bySlot.get(first);
    let b = bySlot.get(second);
    while (a?.candidates[0] && b?.candidates[0] && conflicts(keyed(a.candidates[0]), keyed(b.candidates[0]))) {
      const [winner, loser]: [TwinkSlot, TwinkSlot] = (a.gap ?? -Infinity) >= (b.gap ?? -Infinity) ? [a, b] : [b, a];
      const taken = keyed(winner.candidates[0] as TwinkCandidate);
      bySlot.set(loser.slot, listing(loser, loser.candidates.filter((c) => !conflicts(keyed(c), taken)), offHand));
      a = bySlot.get(first);
      b = bySlot.get(second);
    }
  }
  return slots.map((x) => {
    const s = bySlot.get(x.slot) as TwinkSlot;
    return s.candidates.length > top ? listing(s, s.candidates.slice(0, top), offHand) : s;
  });
}

/** A lookup's gear against one scope and bracket of the table, as a `char twink` report. */
export function lookupReport(
  view: LookupView,
  items: LookupItem[],
  build: string,
  scope: TableScope,
  bracket: number,
  bracketFrom: LookupReadinessReady["bracketFrom"],
  table: BestTable,
): CharTwinkReport {
  const lists = scope.brackets[String(bracket)];
  if (lists === undefined) throw new Error(`no bracket ${bracket} in the table`);
  const bySlot = new Map<number, LookupItem>();
  for (const it of items) {
    const n = BLIZZARD_SLOT[it.slot];
    if (n !== undefined && !bySlot.has(n)) bySlot.set(n, it);
  }
  const wornIn = (n: number): TwinkWorn | null => {
    const it = bySlot.get(n);
    return it === undefined ? null : worn(it, scope, bracket);
  };
  const main = usable(wornIn(MAIN_HAND));
  const twoHandWorn = main !== null && main.item_id !== null && scope.two_hand.includes(main.item_id);
  const offHand = usable(wornIn(OFF_HAND));
  const slots = sharePairs(
    lists.slots.map((s) => slotOf(s, wornIn(s.slot), offHand, twoHandWorn)),
    offHand,
    table.top,
  );
  let words = `Level ${bracket} bracket, weights ${scope.weights_name}`;
  const notes = [...table.notes];
  if (view.level !== null && view.level > bracket) {
    words += `: this character is level ${view.level}, above the bracket's top level`;
    notes.push(
      `This character is level ${view.level}; a bracket's battlegrounds take characters up to its top level only.`,
    );
  }
  return {
    character: view.name,
    file: "",
    mtime_ns: 0,
    flavor_folder: "",
    config_source: "default",
    downloaded: [],
    icons_absent: null,
    gear_kept: null,
    gear_gathered_at_ns: null,
    twink: {
      bracket,
      brackets: [...table.brackets],
      bracket_from: bracketFrom,
      level: view.level,
      class_file: scope.class_file,
      race_id: scope.race_id,
      weights_name: scope.weights_name,
      weight_sets: [...scope.weight_sets],
      weights: { ...scope.weights },
      weights_source: "default",
      tables_build: build,
      slots,
      planner: lists.planner,
      planner_absent: lists.planner_absent,
      gear_without_details: 0,
      gear_in_item: 0,
      no_level_left_out: 0,
      by_name_left_out: 0,
      config_file: null,
      other_side_left_out: 0,
      hotfix_cache: null,
      words,
      notes,
      sources_read: false,
      sources_absent: SOURCES_ABSENT,
      sources_detail: null,
    },
  };
}

/** Why the table has no scope for this class and race, naming what is missing: the race when only it is. */
function noLists(view: LookupView, table: BestTable): string {
  if (table.unreadable) return "The site has no best-item lists right now. Try again in a little while.";
  const classes = `It has lists for these classes: ${table.has.join(", ") || "none yet"}.`;
  if (table.classKnown && !table.raceKnown) {
    const race = view.raceName ?? `race ${String(view.raceId)}`;
    return `The site's best-item table has no lists for this character's race (${race}) yet; it does have this class's lists for other races.`;
  }
  if (table.classKnown) {
    return "The site's best-item table has no lists for this character's class and race together yet.";
  }
  return `The site's best-item table has no lists for this character's class yet. ${classes}`;
}

function scopeWords(scope: TableScope): string {
  return `${scope.race_word} ${scope.class_word}, ${scope.weights_name} weights`;
}

/**
 * Readiness for a lookup, at `asked` (a bracket the visitor picked) or at
 * the bracket of the character's level. The newest build whose table has
 * lists for the character's class and race, and the bracket, is used.
 */
export function lookupReadiness(
  view: LookupView,
  asked: number | null = null,
  load: (classId: number, raceId: number, bracket: number | null) => BestTable = (c, r, b) =>
    loadTable(c, r, {
      brackets: b === null ? [] : [b],
      itemIds: (view.items ?? []).flatMap((i) => (i.itemId === null ? [] : [i.itemId])),
    }),
): LookupReadiness {
  if (view.items === null) {
    return {
      status: "missing",
      reason: "Blizzard did not return what the character wears, so there is nothing to set against the best gear for its level.",
      bracket: null,
      brackets: [],
    };
  }
  if (view.classId === null || view.raceId === null) {
    return {
      status: "missing",
      reason: "Blizzard did not return the character's class or race, and the best items for a level depend on both.",
      bracket: null,
      brackets: [],
    };
  }
  const table = load(view.classId, view.raceId, asked ?? defaultBracket(tableBracketList(), view.level)?.bracket ?? null);
  const chosen = asked !== null ? { bracket: asked, from: "asked" as const } : defaultBracket(table.brackets, view.level);
  const bracket = chosen?.bracket ?? null;
  const matches = Object.entries(table.builds)
    .sort(([a], [b]) => newerFirst(a, b))
    .flatMap(([build, b]) =>
      b.scopes
        .filter((s) => s.class_id === view.classId && s.race_id === view.raceId)
        .map((scope) => ({ build, recorded: b.recorded, scope })),
    );
  const covered = [...new Set(matches.flatMap((m) => m.scope.available))].sort((a, b) => a - b);
  if (matches.length === 0) {
    return {
      status: "missing",
      reason: noLists(view, table),
      bracket,
      brackets: [],
    };
  }
  const hit = bracket === null ? undefined : matches.find((m) => m.scope.available.includes(bracket) && String(bracket) in m.scope.brackets);
  if (hit === undefined || bracket === null || chosen === null) {
    return {
      status: "missing",
      reason: `The site's best-item table has no gear for level ${bracket ?? "?"} for this character's class and race yet.`,
      bracket,
      brackets: covered,
    };
  }
  return {
    status: "ready",
    view: readinessView(lookupReport(view, view.items, hit.build, hit.scope, bracket, chosen.from, table)),
    bracket,
    brackets: covered,
    bracketFrom: chosen.from,
    build: hit.build,
    recorded: hit.recorded,
    scopeWords: scopeWords(hit.scope),
  };
}
