/**
 * What to know before the next fight (M28-12), by battleground and by enemy
 * class, counted from the player's own finished matches. No game fact is
 * stated: only what happened. Private to the uploader (opponent names).
 */

import { enemyClassReports, rivals, type Deaths, type EnemyClass, type Rival } from "./enemies";
import type { MatchSummary } from "./types";

export interface MapPrep {
  map: string;
  matches: number;
  wins: number;
  /** Deaths a match. */
  deaths: number;
  /** The newest match there. */
  lastMatch: string;
  /** Who has killed you there, most first. */
  threats: Rival[];
  /** The enemy classes that have killed you there, most deadly first. */
  classes: EnemyClass[];
}

export interface Prep {
  maps: MapPrep[];
  classes: EnemyClass[];
}

export const SHOWN_THREATS = 3;

export function prepView(all: MatchSummary[], deaths: Deaths): Prep {
  const byMap = new Map<string, MatchSummary[]>();
  for (const m of all) if (m.status === "final") byMap.set(m.map, [...(byMap.get(m.map) ?? []), m]);
  const maps = [...byMap].map(([map, list]): MapPrep => {
    const newest = list.reduce((a, b) => (Date.parse(b.started_at) > Date.parse(a.started_at) ? b : a));
    return {
      map,
      matches: list.length,
      wins: list.filter((m) => m.result === "win").length,
      deaths: list.reduce((n, m) => n + m.stats.deaths, 0) / list.length,
      lastMatch: newest.match_id,
      threats: rivals(list, deaths)
        .filter((r) => r.deaths > 0)
        .slice(0, SHOWN_THREATS),
      classes: enemyClassReports(list, deaths)
        .filter((c) => c.deaths > 0)
        .sort((a, b) => b.deaths - a.deaths)
        .slice(0, SHOWN_THREATS),
    };
  });
  return {
    maps: maps.sort((a, b) => b.matches - a.matches || a.map.localeCompare(b.map)),
    classes: enemyClassReports(all, deaths),
  };
}
