/**
 * What the player's synced battlegrounds and practice segments say about the
 * enemies they meet (M28-06): the record against each class, what lands the
 * killing blow, and things to work on. Every figure is counted from the
 * player's own synced data; nothing here knows a game fact. Pure functions,
 * private to the uploader (killer names).
 */

import { className, formatRate } from "./format";
import type { MatchDeath } from "./myhistory";
import type { SegmentsView } from "./practice-segments";
import { classMatchups } from "./season";
import type { ClassToken, MatchSummary } from "./types";

export type Deaths = Record<string, MatchDeath[]>;

export interface Counted {
  name: string;
  count: number;
}

export interface Rival {
  name: string;
  realm: string;
  class: ClassToken | null;
  /** The player's killing blows on them. */
  kills: number;
  /** Their killing blows on the player. */
  deaths: number;
  /** What they landed them with, most used first. */
  spells: Counted[];
}

export interface EnemyClass {
  class: ClassToken;
  matches: number;
  wins: number;
  losses: number;
  rate: number;
  kills: number;
  deaths: number;
  /** The spells this class's killing blows landed with, most used first. */
  spells: Counted[];
  /** The middle moment of those deaths, seconds into the match, or null with none. */
  medianDeathAt: number | null;
  /** This class's players who killed you, most first. */
  rivals: Rival[];
  /** They kill you more often than you kill them, at least twice. */
  trouble: boolean;
}

function ranked(names: (string | null)[]): Counted[] {
  const counts = new Map<string, number>();
  for (const n of names) if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

const final = (matches: MatchSummary[]): MatchSummary[] => matches.filter((m) => m.status === "final");

/** Every opponent across final matches, the ones who killed you most first. */
export function rivals(matches: MatchSummary[], deaths: Deaths): Rival[] {
  const found = new Map<string, Rival & { landed: (string | null)[] }>();
  for (const m of final(matches)) {
    for (const o of m.opponents) {
      const key = `${o.name}\n${o.realm}`;
      const r = found.get(key) ?? { name: o.name, realm: o.realm, class: null, kills: 0, deaths: 0, spells: [], landed: [] };
      r.class = r.class ?? o.class;
      r.kills += o.kills;
      r.deaths += o.deaths;
      for (const d of deaths[m.match_id] ?? []) if (d.killer === o.name) r.landed.push(d.spell);
      found.set(key, r);
    }
  }
  return [...found.values()]
    .map(({ landed, ...r }) => ({ ...r, spells: ranked(landed) }))
    .sort((a, b) => b.deaths - a.deaths || a.kills - b.kills || a.name.localeCompare(b.name));
}

/** The record against each enemy class, the ones that trouble you first. */
export function enemyClassReports(matches: MatchSummary[], deaths: Deaths): EnemyClass[] {
  const all = rivals(matches, deaths);
  const done = final(matches);
  return classMatchups(matches)
    .map((c) => {
      const theirs = done.flatMap((m) => (deaths[m.match_id] ?? []).filter((d) => d.class === c.class));
      const records = done.flatMap((m) => m.classes.filter((r) => r.class === c.class));
      const kills = records.reduce((n, r) => n + r.kills, 0);
      const died = records.reduce((n, r) => n + r.deaths, 0);
      return {
        class: c.class,
        matches: c.matches,
        wins: c.wins,
        losses: c.losses,
        rate: c.rate,
        kills,
        deaths: died,
        spells: ranked(theirs.map((d) => d.spell)),
        medianDeathAt: median(theirs.map((d) => d.at_s)),
        rivals: all.filter((r) => r.class === c.class && r.deaths > 0),
        trouble: died >= 2 && died > kills,
      };
    })
    .sort(
      (a, b) =>
        Number(b.trouble) - Number(a.trouble) || b.deaths - b.kills - (a.deaths - a.kills) || b.deaths - a.deaths || a.class.localeCompare(b.class),
    );
}

export interface Finding {
  key: string;
  title: string;
  detail: string;
  /** The class it is about, when it is about one. */
  class?: ClassToken;
}

/** A difference in win rate or deaths is said from at least this many matches. */
export const MIN_SAMPLE = 3;

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * Things to work on, from the player's own figures only. Each states what was
 * counted; none says how to play a class.
 */
export function findings(matches: MatchSummary[], deaths: Deaths): Finding[] {
  const done = final(matches);
  const out: Finding[] = [];
  if (!done.length) return out;

  for (const c of enemyClassReports(matches, deaths).filter((c) => c.trouble).slice(0, 2)) {
    const spell = c.spells[0];
    out.push({
      key: `class-${c.class}`,
      class: c.class,
      title: `${className(c.class)}s get the better of you`,
      detail:
        `They have killed you ${plural(c.deaths, "time")} to your ${plural(c.kills, "kill")}.` +
        (spell ? ` ${spell.name} landed ${spell.count} of those killing blows.` : ""),
    });
  }

  const winRate = (list: MatchSummary[]): number => list.filter((m) => m.result === "win").length / list.length;
  const overall = winRate(done);
  const maps = new Map<string, MatchSummary[]>();
  for (const m of done) maps.set(m.map, [...(maps.get(m.map) ?? []), m]);
  const worst = [...maps]
    .filter(([, list]) => list.length >= MIN_SAMPLE)
    .map(([map, list]) => ({ map, n: list.length, rate: winRate(list) }))
    .sort((a, b) => a.rate - b.rate)[0];
  if (worst && overall - worst.rate >= 0.1) {
    out.push({
      key: "map",
      title: `${worst.map} is your weakest battleground`,
      detail: `You win ${formatRate(worst.rate)} of ${worst.n} there, against ${formatRate(overall)} of ${done.length} everywhere.`,
    });
  }

  const average = (list: MatchSummary[]): number => list.reduce((n, m) => n + m.stats.deaths, 0) / list.length;
  const won = done.filter((m) => m.result === "win");
  const lost = done.filter((m) => m.result === "loss");
  if (won.length >= MIN_SAMPLE && lost.length >= MIN_SAMPLE && average(lost) - average(won) >= 0.5) {
    out.push({
      key: "deaths",
      title: "You die more in the matches you lose",
      detail: `${average(lost).toFixed(1)} deaths a match in losses, ${average(won).toFixed(1)} in wins.`,
    });
  }
  return out;
}

export interface Creature {
  name: string;
  segments: number;
  seconds: number;
  /** Everything those segments did, not only to this target. */
  damage: number;
  /** That damage over the segments' time, or null for none. */
  dps: number | null;
}

/**
 * The newest synced log's practice segments by the one name each lists, the
 * slowest first. A segment listing several names is left out. The figures are
 * whole segments', not damage to the named target: a character's report leaves
 * other players out of `targets` and still counts the damage on them.
 */
export function creatures(view: SegmentsView): { rows: Creature[]; mixed: number } {
  const found = new Map<string, Creature>();
  let mixed = 0;
  for (const s of view.segments) {
    const [name, ...rest] = s.targets;
    if (!name) continue;
    if (rest.length) {
      mixed += 1;
      continue;
    }
    const c = found.get(name) ?? { name, segments: 0, seconds: 0, damage: 0, dps: null };
    c.segments += 1;
    c.seconds += s.seconds;
    c.damage += s.damage;
    c.dps = c.seconds > 0 ? c.damage / c.seconds : null;
    found.set(name, c);
  }
  const rows = [...found.values()].sort((a, b) => (a.dps ?? 0) - (b.dps ?? 0) || a.name.localeCompare(b.name));
  return { rows, mixed };
}
