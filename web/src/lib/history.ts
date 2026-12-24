import type { ClassToken, MatchSummary } from "./types";

/** Wins, losses and draws over a set of matches. */
export interface WinRate {
  key: string;
  matches: number;
  wins: number;
  losses: number;
  draws: number;
  /** wins / matches, 0 when there are none. */
  rate: number;
}

/** The player's running record against one opponent, across matches. */
export interface OpponentTally {
  name: string;
  realm: string;
  class: ClassToken | null;
  matches: number;
  kills: number;
  deaths: number;
}

/** The player's running record against one class, across matches. */
export interface ClassTally {
  class: ClassToken;
  kills: number;
  deaths: number;
}

/** Everything `/me` shows. Private to the player: it holds opponent names. */
export interface History {
  matches: MatchSummary[];
  overall: WinRate;
  byMap: WinRate[];
  byBracket: WinRate[];
  opponents: OpponentTally[];
  classes: ClassTally[];
}

function tally(key: string, matches: MatchSummary[]): WinRate {
  const wins = matches.filter((m) => m.result === "win").length;
  const losses = matches.filter((m) => m.result === "loss").length;
  const draws = matches.filter((m) => m.result === "draw").length;
  return {
    key,
    matches: matches.length,
    wins,
    losses,
    draws,
    rate: matches.length === 0 ? 0 : wins / matches.length,
  };
}

function groupBy(matches: MatchSummary[], keyOf: (m: MatchSummary) => string): WinRate[] {
  const groups = new Map<string, MatchSummary[]>();
  for (const m of matches) {
    const key = keyOf(m);
    const list = groups.get(key);
    if (list) list.push(m);
    else groups.set(key, [m]);
  }
  return [...groups.entries()]
    .map(([key, list]) => tally(key, list))
    .sort((a, b) => b.matches - a.matches || a.key.localeCompare(b.key));
}

/**
 * Builds the history from the player's summaries. Only final summaries count
 * toward win rates and records: a provisional one is replaced in place when
 * its final one lands, and may still change (ADR-0050, amendment of
 * 2026-12-13). Every summary, provisional or final, is listed.
 */
export function buildHistory(all: MatchSummary[]): History {
  const matches = [...all].sort((a, b) => b.started_at.localeCompare(a.started_at));
  const counted = matches.filter((m) => m.status === "final");

  const opponents = new Map<string, OpponentTally>();
  const classes = new Map<ClassToken, ClassTally>();
  for (const m of counted) {
    for (const o of m.opponents) {
      const key = `${o.name}-${o.realm}`;
      const t = opponents.get(key) ?? {
        name: o.name,
        realm: o.realm,
        class: o.class,
        matches: 0,
        kills: 0,
        deaths: 0,
      };
      t.matches += 1;
      t.kills += o.kills;
      t.deaths += o.deaths;
      opponents.set(key, t);
    }
    for (const c of m.classes) {
      const t = classes.get(c.class) ?? { class: c.class, kills: 0, deaths: 0 };
      t.kills += c.kills;
      t.deaths += c.deaths;
      classes.set(c.class, t);
    }
  }

  return {
    matches,
    overall: tally("All battlegrounds", counted),
    byMap: groupBy(counted, (m) => m.map),
    // A match with no level group has no row of its own (M31-15).
    byBracket: groupBy(counted.filter((m) => m.bracket !== ""), (m) => m.bracket),
    opponents: [...opponents.values()].sort(
      (a, b) =>
        b.kills + b.deaths - (a.kills + a.deaths) || a.name.localeCompare(b.name),
    ),
    classes: [...classes.values()].sort(
      (a, b) => b.kills + b.deaths - (a.kills + a.deaths) || a.class.localeCompare(b.class),
    ),
  };
}
