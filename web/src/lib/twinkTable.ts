/**
 * Reads the best-item tables `scripts/gen_web_twink.py` writes under
 * `src/generated/twink-best/` (M26-22, M26-31), only as much as a request
 * needs: the class and race's lists for the brackets asked, and the scores of
 * the items a character wears. Server-only: the files hold about 13 MB, and
 * none reaches a browser. Each file is read once per server process.
 *
 * The shapes are the generator's (`tests/scripts/test_gen_web_twink.py` grades
 * the files; `tests/unit/lookupReadiness.test.ts` grades this reader).
 */

import "server-only";

import { readFileSync } from "node:fs";
import path from "node:path";

import type { TwinkCandidate, TwinkStat } from "@/generated/reports";
import type { BestTable, TableBracket, TableItem, TableScope } from "./lookupReadiness";

const ROOT = path.join(process.cwd(), "src", "generated", "twink-best");

interface IndexClass {
  class_id: number;
  class_word: string;
  weight_sets: string[];
  weights: Record<string, Record<string, number>>;
  races: Record<string, string>;
  brackets: number[];
}

interface Index {
  brackets: number[];
  top: number;
  notes: string[];
  builds: Record<string, { recorded: string; classes: Record<string, IndexClass> }>;
}

type FileCandidate = Omit<
  TwinkCandidate,
  "worn" | "score_gain" | "stat_changes" | "icon" | "source" | "sources" | "source_counts"
>;
type FileSlot = { slot: number; slot_name: string | null; candidates: FileCandidate[] };
interface BracketFile {
  variants: FileSlot[][];
  races: Record<string, [number, string | null, string | null]>;
}
/** The fifth entry, `[unique, limit_category]`, only for a one-of-a-kind item. */
type Facts = Record<string, [string, number, TableItem["stats_from"], Record<string, string | null>, [number, number]?]>;
type Scores = Record<string, [number | null, string | null, Record<string, [number | null, number]>]>;
/** Stat amounts as flat `[stat, amount, ...]` lists. */
interface StatsFile {
  names: Record<string, string>;
  two_hand: number[];
  items: Record<string, number[]>;
}
type SuffixStats = Record<string, Record<string, number[]>>;

const memo = new Map<string, unknown>();

function read(rel: string): unknown {
  let v = memo.get(rel);
  if (v === undefined) {
    v = JSON.parse(readFileSync(path.join(ROOT, rel), "utf8")) as unknown;
    memo.set(rel, v);
  }
  return v;
}

function index(): Index {
  return read("index.json") as Index;
}

/** The brackets the tables list, whatever a class has; none when the index cannot be read. */
export function tableBracketList(): number[] {
  try {
    return index().brackets;
  } catch {
    return [];
  }
}

/** "1.60.1.70888" before "1.60.1.71037": by each dotted part as a number. */
function newerFirst(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export interface LoadOptions {
  /** Brackets to load lists for; "all" for every one the class has. */
  brackets: readonly number[] | "all";
  /** Item ids to load scores for. */
  itemIds: readonly number[];
  /** Only these builds (a test of one recording); default every build. */
  builds?: readonly string[];
}

/**
 * The table for one class and race: for each build that has lists for both,
 * its default weight set's scope, with only the asked brackets' lists and the
 * asked items. A class or race no build lists gives a table with no scope.
 */
export function loadTable(classId: number, raceId: number, opts: LoadOptions): BestTable {
  let idx: Index;
  try {
    idx = index();
  } catch {
    // A file that is missing or unreadable is "no lists right now", never an error page.
    return { brackets: [], top: 0, notes: [], builds: {}, has: [], classKnown: false, raceKnown: false, unreadable: true };
  }
  const builds: BestTable["builds"] = {};
  const has = new Set<string>();
  let classKnown = false;
  let raceKnown = false;
  let unreadable = false;
  for (const [build, b] of Object.entries(idx.builds).sort(([x], [y]) => newerFirst(x, y))) {
    if (opts.builds !== undefined && !opts.builds.includes(build)) continue;
    const scopes: TableScope[] = [];
    for (const [classFile, c] of Object.entries(b.classes)) {
      has.add(c.class_word);
      const raceWord = c.races[String(raceId)];
      if (raceWord !== undefined) raceKnown = true;
      if (c.class_id === classId) classKnown = true;
      if (c.class_id !== classId || raceWord === undefined) continue;
      const weights = c.weight_sets[0];
      if (weights === undefined) continue;
      const ask = opts.brackets;
      const wanted = ask === "all" ? c.brackets : c.brackets.filter((n) => ask.includes(n));
      const brackets: Record<string, TableBracket> = {};
      let scoreItems: Record<string, TableItem>;
      let twoHand: number[];
      try {
        for (const n of wanted) brackets[String(n)] = bracket(`${build}/${classFile}.${weights}.${n}.json`, raceId);
        scoreItems = items(build, `${classFile}.${weights}`, opts.itemIds);
        twoHand = twoHanded(build, opts.itemIds);
      } catch {
        unreadable = true;
        continue;
      }
      scopes.push({
        class_file: classFile,
        class_id: c.class_id,
        race_id: raceId,
        class_word: c.class_word,
        race_word: raceWord,
        weights_name: weights,
        weight_sets: c.weight_sets,
        weights: { ...(c.weights[weights] ?? {}) },
        available: c.brackets,
        brackets,
        items: scoreItems,
        two_hand: twoHand,
      });
    }
    builds[build] = { recorded: b.recorded, scopes };
  }
  return { brackets: idx.brackets, top: idx.top, notes: idx.notes, builds, has: [...has], classKnown, raceKnown, unreadable };
}

function bracket(rel: string, raceId: number): TableBracket {
  const f = read(rel) as BracketFile;
  const entry = f.races[String(raceId)];
  const slots = entry === undefined ? undefined : f.variants[entry[0]];
  if (entry === undefined || slots === undefined) throw new Error(`${rel} has no lists for race ${raceId}`);
  return {
    planner: entry[1],
    planner_absent: entry[2],
    slots: slots.map((s) => ({
      ...s,
      // What the tables never have: no icon, no source (the app on a player's computer reads those).
      candidates: s.candidates.map((c) => ({
        ...c,
        worn: false,
        score_gain: null,
        stat_changes: null,
        icon: null,
        source: null,
        sources: [],
        source_counts: {},
      })),
    })),
  };
}

/** Which of `ids` are two-handed weapons, in the table or only in the game's item list. */
function twoHanded(build: string, ids: readonly number[]): number[] {
  if (ids.length === 0) return [];
  const all = new Set((read(`${build}/stats.json`) as StatsFile).two_hand);
  return ids.filter((id) => all.has(id));
}

/** The amounts by stat, `parts` summed, in stat order, as `twink._stats` lists them. */
function statList(names: Record<string, string>, ...parts: (number[] | undefined)[]): TwinkStat[] {
  const total = new Map<number, number>();
  for (const flat of parts) {
    if (flat === undefined) continue;
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const stat = flat[i] as number;
      total.set(stat, (total.get(stat) ?? 0) + (flat[i + 1] as number));
    }
  }
  return [...total]
    .filter(([, amount]) => amount !== 0)
    .sort(([a], [b]) => a - b)
    .map(([stat, amount]) => ({ stat, name: names[String(stat)] ?? `stat ${stat}`, amount }));
}

function items(build: string, set: string, ids: readonly number[]): Record<string, TableItem> {
  const out: Record<string, TableItem> = {};
  if (ids.length === 0) return out;
  const facts = read(`${build}/items.json`) as Facts;
  const scores = read(`${build}/${set}.scores.json`) as Scores;
  const stats = read(`${build}/stats.json`) as StatsFile;
  const extra = read(`${build}/suffix-stats.json`) as SuffixStats;
  for (const id of ids) {
    const fact = facts[String(id)];
    const score = scores[String(id)];
    if (fact === undefined || score === undefined) continue;
    const suffixes: TableItem["suffixes"] = {};
    for (const [list, name] of Object.entries(fact[3])) {
      const s = score[2][list];
      if (s === undefined) continue;
      const own = stats.items[String(id)];
      const part = extra[String(id)]?.[list];
      suffixes[list] = {
        name,
        score: s[0],
        suffix_score: s[1],
        stats: statList(stats.names, own, part),
        suffix_stats: statList(stats.names, part),
      };
    }
    out[String(id)] = {
      name: fact[0],
      required_level: fact[1],
      ...(fact[4] ? { unique: fact[4][0] === 1, limit_category: fact[4][1] } : {}),
      score: score[0],
      unscored: score[1],
      stats_from: fact[2],
      stats: statList(stats.names, stats.items[String(id)]),
      suffixes,
    };
  }
  return out;
}
