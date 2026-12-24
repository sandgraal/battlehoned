/**
 * The timeline's story (M28-05): the character's saves and battlegrounds as
 * one dated record, and the character as it was at each save. Everything here
 * is regrouped from the synced `char history` and `char gear` reports and the
 * player's own matches; nothing is guessed. No other player's name is read.
 */

import {
  dash,
  nsToIso,
  num,
  oneDecimal,
  paperdoll,
  rec,
  recs,
  shown,
  todayView,
  type TimelineEntry,
  type TimelineView,
} from "./character";
import type { CharGearReport, CharHistoryReport } from "./reports";
import { visible } from "./safetext";
import { professionName } from "./skillLines";
import type { MatchSummary } from "./types";

export type EventFilter = "all" | "levels" | "gear" | "professions" | "talents" | "battles";

export const FILTERS: { id: EventFilter; label: string }[] = [
  { id: "all", label: "Everything" },
  { id: "levels", label: "Levels" },
  { id: "gear", label: "Gear" },
  { id: "professions", label: "Professions" },
  { id: "talents", label: "Talents and spec" },
  { id: "battles", label: "Battlegrounds" },
];

/** What a save is remembered for, from its own figures against the one before. */
export function highlights(entry: TimelineEntry): string[] {
  const out: string[] = [];
  if (entry.levelGain && entry.levelGain > 0 && entry.level !== null) {
    out.push(`+${entry.levelGain} level${entry.levelGain === 1 ? "" : "s"}`);
    const before = entry.level - entry.levelGain;
    const ten = Math.floor(entry.level / 10) * 10;
    if (ten > before) out.push(`Passed level ${ten}`);
  }
  const gear = entry.changes.filter((c) => c.kind === "gear").length;
  if (gear) out.push(`${gear} gear change${gear === 1 ? "" : "s"}`);
  return out;
}

/** Whether a save has something to show under a filter. */
export function entryMatches(entry: TimelineEntry, filter: EventFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "levels":
      return entry.first || Boolean(entry.levelGain);
    case "gear":
      return entry.changes.some((c) => c.kind === "gear");
    case "professions":
      return entry.changes.some((c) => c.kind === "profession");
    case "talents":
      return entry.changes.some((c) => c.kind === "talents" || c.kind === "spec");
    case "battles":
      return false;
  }
}

export interface BattleDay {
  /** The UTC day, "2026-12-13". */
  day: string;
  /** The latest match of that day, ISO 8601. */
  at: string;
  matches: number;
  wins: number;
  losses: number;
  maps: string[];
  killingBlows: number;
  /** New personal bests set that day, in words. */
  bests: string[];
}

const BESTS = [
  { key: "killing_blows", word: "killing blows" },
  { key: "damage", word: "damage" },
  { key: "healing", word: "healing" },
] as const;

/** The player's finished battlegrounds by day, newest first, with the bests each day set. */
export function battleDays(matches: MatchSummary[]): BattleDay[] {
  const counted = matches
    .filter((m) => m.status === "final" && !Number.isNaN(Date.parse(m.started_at)))
    .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  const best = { killing_blows: 0, damage: 0, healing: 0 };
  const days = new Map<string, BattleDay>();
  let first = true;
  for (const m of counted) {
    const at = new Date(m.started_at).toISOString();
    const key = at.slice(0, 10);
    const day = days.get(key) ?? { day: key, at, matches: 0, wins: 0, losses: 0, maps: [], killingBlows: 0, bests: [] };
    day.at = at;
    day.matches += 1;
    if (m.result === "win") day.wins += 1;
    if (m.result === "loss") day.losses += 1;
    day.killingBlows += m.stats.killing_blows;
    const map = visible(m.map);
    if (!day.maps.includes(map)) day.maps.push(map);
    for (const { key: k, word } of BESTS) {
      const value = m.stats[k];
      if (value > best[k]) {
        best[k] = value;
        // The first match on record sets no "new" best: there was none to beat.
        if (!first) {
          const text = `Most ${word} yet: ${value.toLocaleString("en-US")}`;
          day.bests = [...day.bests.filter((b) => !b.startsWith(`Most ${word} `)), text];
        }
      }
    }
    first = false;
    days.set(key, day);
  }
  return [...days.values()].reverse();
}

export type Moment =
  | { kind: "save"; at: string; entry: TimelineEntry }
  | { kind: "battle"; at: string; day: BattleDay };

/** Saves and battle days together, newest first. */
export function moments(view: TimelineView, days: BattleDay[], filter: EventFilter): Moment[] {
  const out: Moment[] = view.entries
    .filter((e) => entryMatches(e, filter))
    .map((entry) => ({ kind: "save", at: entry.savedAt, entry }));
  if (filter === "all" || filter === "battles") {
    for (const day of days) out.push({ kind: "battle", at: day.at, day });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** "2026-12-…" → "December 2026". */
export function monthLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Undated";
  return d.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

// ─── the character as it was ────────────────────────────────────────────────

export interface ThenSlot {
  slot: number;
  slotName: string;
  /** Null: nothing worn there, or not known (`known` says which). */
  name: string | null;
  itemLevel: number | null;
  known: boolean;
  /** Something else is worn there now. */
  changedSince: boolean;
  now: string | null;
}

export interface Then {
  savedAt: string;
  level: number | null;
  itemLevel: string;
  spec: string | null;
  professions: { name: string; rank: string }[];
  slots: ThenSlot[];
  /** Why some gear may be missing, in the player's words. */
  caveat: string | null;
}

interface Worn {
  name: string | null;
  itemLevel: number | null;
}

function worn(v: unknown): Worn {
  if (v === null || v === undefined) return { name: null, itemLevel: null };
  const r = rec(v);
  return { name: visible(typeof r.name === "string" && r.name ? r.name : "an item"), itemLevel: num(r.item_level) };
}

/**
 * Each save, newest first. A slot at a save is what the last change up to it
 * put there; else what the first later change took out; else, for a slot no
 * later save changed, what is worn now. Professions are read the same way.
 * None of this reaches across a save that was not compared with the one before
 * it: what happened there is not on record, so the value is unknown instead.
 */
export function thenViews(history: CharHistoryReport, gear: CharGearReport | null): Then[] {
  const rows = recs(rec(history).rows)
    .filter((r) => num(r.saved_at_ns) !== null)
    .sort((a, b) => (num(a.saved_at_ns) ?? 0) - (num(b.saved_at_ns) ?? 0));
  const doll = gear ? paperdoll(gear) : null;
  const current = doll ? [...doll.left, ...doll.right, ...doll.bottom] : [];
  const nowProfs = gear ? todayView(gear).professions : [];

  const slotNames = new Map(current.map((s) => [s.slot, s.slotName]));
  const profNames = new Map<number, string>();
  for (const r of rows) {
    for (const g of recs(r.gear_changes)) {
      const n = num(g.slot);
      if (n !== null && !slotNames.has(n)) slotNames.set(n, shown(g.slot_name) ?? `Slot ${n}`);
    }
    for (const q of recs(r.profession_changes)) {
      const line = num(q.skill_line);
      if (line !== null) profNames.set(line, professionName(typeof q.name === "string" ? q.name : null, line));
    }
  }
  const gearGap = rows.some((r, i) => i > 0 && Boolean(r.gear_not_compared));

  return rows
    .map((row, i): Then => {
      // The change to `key` nearest this save, looking back (`past`) and ahead
      // (`next`), within the run of compared saves around it. `toNow`: that run
      // reaches the latest save.
      const around = (list: string, gap: string, key: string, want: number) => {
        const at = (j: number) => recs(rows[j]?.[list]).find((c) => num(c[key]) === want);
        const broken = (j: number) => j > 0 && Boolean(rows[j]?.[gap]);
        let past: Record<string, unknown> | undefined;
        for (let j = i; j >= 0 && !past; j--) {
          past = at(j);
          if (broken(j)) break;
        }
        let next: Record<string, unknown> | undefined;
        let toNow = true;
        for (let j = i + 1; j < rows.length && !next; j++) {
          if (broken(j)) {
            toNow = false;
            break;
          }
          next = at(j);
        }
        return { past, next, toNow };
      };
      const slots = [...slotNames]
        .sort((a, b) => a[0] - b[0])
        .map(([slot, slotName]): ThenSlot => {
          const { past, next, toNow } = around("gear_changes", "gear_not_compared", "slot", slot);
          const here = current.find((s) => s.slot === slot);
          const nowName = here && !here.empty ? here.name : null;
          let was: Worn | null = null;
          if (past) was = worn(past.after);
          else if (next) was = worn(next.before);
          else if (here && toNow) was = { name: nowName, itemLevel: here.itemLevel };
          return {
            slot,
            slotName,
            name: was?.name ?? null,
            itemLevel: was?.itemLevel ?? null,
            known: was !== null,
            changedSince: was !== null && here !== undefined && was.name !== nowName,
            now: nowName,
          };
        });

      const shownLines = new Set<number>();
      const professions = [...profNames].flatMap(([line, name]) => {
        const { past, next } = around("profession_changes", "professions_not_compared", "skill_line", line);
        const rank = past ? num(past.after) : next ? num(next.before) : null;
        const max = past ? num(past.max_after) : next ? num(next.max_before) : null;
        if (rank === null) return [];
        shownLines.add(line);
        return [{ name, rank: max === null ? `${rank}` : `${rank} of ${max}` }];
      });
      // A profession no save ever changed is only known to be as it is now.
      if (i === rows.length - 1) {
        for (const p of nowProfs) {
          // By skill line, not by name: two unnamed ones are both "A profession".
          if (p.line === null || !shownLines.has(p.line)) {
            professions.push({ name: p.name, rank: `${dash(p.rank)} of ${dash(p.max)}` });
          }
        }
      }

      return {
        savedAt: nsToIso(row.saved_at_ns) ?? "",
        level: num(row.level),
        itemLevel: oneDecimal(row.item_level),
        spec: shown(row.spec_name),
        professions,
        slots,
        caveat: gearGap ? "Some saves could not be compared, so gear here may be incomplete." : null,
      };
    })
    .reverse();
}
