/**
 * The season view (M26-15): the player's synced battlegrounds as win rates
 * by battleground, by bracket and by class matchup. Built on `buildHistory`
 * (history.ts), so the same rule holds: only final summaries count, and a
 * provisional one is listed but left out (ADR-0050, amendment of 2026-12-13).
 *
 * A class matchup is a class the enemy team had in the match: a match counts
 * once toward each class the summary names among the opponents, so the
 * rates are class-level counts only, never a name (ADR-0050 decision 7).
 */

import { buildHistory, type WinRate } from "./history";
import type { ClassToken, MatchSummary } from "./types";

const CLASSES: readonly ClassToken[] = [
  "WARRIOR",
  "PALADIN",
  "HUNTER",
  "ROGUE",
  "PRIEST",
  "SHAMAN",
  "MAGE",
  "WARLOCK",
  "DRUID",
];

export function isClassToken(v: unknown): v is ClassToken {
  return typeof v === "string" && (CLASSES as readonly string[]).includes(v);
}

export interface ClassMatchup extends WinRate {
  class: ClassToken;
}

export interface SeasonView {
  overall: WinRate;
  byMap: WinRate[];
  byBracket: WinRate[];
  byClass: ClassMatchup[];
  /** Matches listed but not counted: provisional ones. */
  provisional: number;
  /** The first and last match counted, ISO 8601, or null with none. */
  from: string | null;
  to: string | null;
}

/** The enemy classes a match names: its class records and its opponents. */
export function enemyClasses(m: MatchSummary): Set<ClassToken> {
  const out = new Set<ClassToken>();
  for (const c of Array.isArray(m.classes) ? m.classes : []) if (isClassToken(c.class)) out.add(c.class);
  for (const o of Array.isArray(m.opponents) ? m.opponents : []) if (isClassToken(o.class)) out.add(o.class);
  return out;
}

export function classMatchups(matches: MatchSummary[]): ClassMatchup[] {
  const tallies = new Map<ClassToken, ClassMatchup>();
  for (const m of matches) {
    if (m.status !== "final") continue;
    for (const cls of enemyClasses(m)) {
      const t = tallies.get(cls) ?? { class: cls, key: cls, matches: 0, wins: 0, losses: 0, draws: 0, rate: 0 };
      t.matches += 1;
      if (m.result === "win") t.wins += 1;
      else if (m.result === "loss") t.losses += 1;
      else if (m.result === "draw") t.draws += 1;
      tallies.set(cls, t);
    }
  }
  return [...tallies.values()]
    .map((t) => ({ ...t, rate: t.matches ? t.wins / t.matches : 0 }))
    .sort((a, b) => b.matches - a.matches || a.class.localeCompare(b.class));
}

export function seasonView(all: MatchSummary[]): SeasonView {
  const h = buildHistory(all);
  const counted = h.matches.filter((m) => m.status === "final");
  return {
    overall: h.overall,
    byMap: h.byMap,
    byBracket: h.byBracket,
    byClass: classMatchups(all),
    provisional: h.matches.length - counted.length,
    from: counted.length ? (counted[counted.length - 1]?.started_at ?? null) : null,
    to: counted.length ? (counted[0]?.started_at ?? null) : null,
  };
}
