/**
 * What killed you, by kind of enemy, with what to do (M28-13). The counts are
 * the player's synced battlegrounds; the advice lines are this site's general
 * advice and say so on the page. A death with no class (a creature, a pet, or
 * a player the log did not place) is one group: the match data carries no
 * creature type.
 */

import type { Deaths } from "./enemies";
import { className } from "./format";
import { visible } from "./safetext";
import type { ClassToken, MatchSummary } from "./types";

const ADVICE: Record<ClassToken | "OTHER", string> = {
  WARRIOR: "Stay at range and break away from the charge; save a slow, root or fear for when they reach you.",
  PALADIN: "Wait out their shield before committing; interrupt heals and move away from the stun.",
  HUNTER: "Close in past their minimum range or break line of sight; kill or control the pet if it holds you.",
  ROGUE: "Keep a way out ready for the stun (trinket or defensive), and stay near others when you expect one.",
  PRIEST: "Interrupt the heal and the mana burn; move away if their fear is up.",
  SHAMAN: "Interrupt heals, and destroy the totem that is hurting you.",
  MAGE: "Interrupt the long casts and hold your escape for the root and freeze.",
  WARLOCK: "Interrupt the fear and the big casts, and remove the curse or the pet if you can.",
  DRUID: "They leave slows and roots by shifting; interrupt the heals and do not chase far.",
  OTHER: "These are creatures, pets or players the log did not place. Watch where you stand and which guards or totems are near before you engage.",
};

export interface KillerGroup {
  class: ClassToken | null;
  label: string;
  deaths: number;
  abilities: { name: string; count: number }[];
  /** The middle moment of those deaths, seconds into the match. */
  medianAt: number;
  advice: string;
}

export function killerGroups(matches: MatchSummary[], deaths: Deaths): KillerGroup[] {
  const found = new Map<ClassToken | null, { spells: Map<string, number>; times: number[] }>();
  for (const m of matches) {
    if (m.status !== "final") continue;
    for (const d of deaths[m.match_id] ?? []) {
      const g = found.get(d.class) ?? { spells: new Map<string, number>(), times: [] };
      const spell = d.spell ? visible(d.spell) : "an attack the log did not name";
      g.spells.set(spell, (g.spells.get(spell) ?? 0) + 1);
      g.times.push(d.at_s);
      found.set(d.class, g);
    }
  }
  return [...found]
    .map(([token, g]) => {
      const times = [...g.times].sort((a, b) => a - b);
      return {
        class: token,
        label: token ? className(token) : "Creatures and others",
        deaths: times.length,
        abilities: [...g.spells]
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
        medianAt: times[Math.floor((times.length - 1) / 2)] ?? 0,
        advice: ADVICE[token ?? "OTHER"],
      };
    })
    .sort((a, b) => b.deaths - a.deaths || a.label.localeCompare(b.label));
}
