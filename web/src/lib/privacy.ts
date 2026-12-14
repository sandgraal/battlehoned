import type { MatchSummary, PublicRecap } from "./types";

/**
 * The public projection of a match summary (ADR-0050 decision 7).
 *
 * Opponent names are private to the uploader. A public page or share card
 * gets the player's own figures and class-level counts only, so this builds
 * the public shape field by field from an allowlist and never spreads the
 * summary: a field a later packet version adds stays private until someone
 * adds it here on purpose.
 */
export function toPublicRecap(summary: MatchSummary): PublicRecap {
  return {
    match_id: summary.match_id,
    status: summary.status,
    map: summary.map,
    bracket: summary.bracket,
    result: summary.result,
    started_at: summary.started_at,
    duration_s: summary.duration_s,
    player: {
      name: summary.player.name,
      realm: summary.player.realm,
      class: summary.player.class,
      faction: summary.player.faction,
      level: summary.player.level,
    },
    stats: {
      damage: summary.stats.damage,
      healing: summary.stats.healing,
      killing_blows: summary.stats.killing_blows,
      deaths: summary.stats.deaths,
    },
    killed_by: summary.killed_by.map((d) => ({
      at_s: d.at_s,
      killer_class: d.killer_class,
      ability: d.ability,
    })),
    classes: summary.classes.map((c) => ({ class: c.class, kills: c.kills, deaths: c.deaths })),
    opponent_count: summary.opponents.length,
    team_score: null,
  };
}
