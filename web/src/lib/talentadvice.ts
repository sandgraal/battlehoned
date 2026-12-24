/**
 * Talent advice per goal from the player's own figures (M28-13): unspent and
 * half-spent points, the saved plan named for the goal against what the
 * character runs, talents that are also spells and whether they are cast, and
 * the synced battlegrounds. Nothing here knows what a talent does: it matches
 * names and counts.
 */

import type { Learned } from "./advice";
import { NEVER_CAST_MIN_CASTS } from "./advice";
import { pointsWords } from "./talentpoints";
import { comparePicks, maxRank, spent, type Picks, type SavedTalentPlan, type Tree } from "./talentplan";

export type Goal = "pvp" | "solo" | "dungeon" | "raid";

export const GOALS: { id: Goal; label: string; plan: RegExp }[] = [
  { id: "pvp", label: "PvP", plan: /pvp|bg|arena|twink/i },
  { id: "solo", label: "Solo", plan: /solo|level|farm|quest/i },
  { id: "dungeon", label: "Dungeon", plan: /dungeon|group|heroic|tank|heal/i },
  { id: "raid", label: "Raid", plan: /raid|boss/i },
];

export interface OwnTalentData {
  tree: Tree | null;
  recorded: Picks | null;
  plans: SavedTalentPlan[];
  /** The learned spells of `char spells`; empty without it. */
  spells: Learned[];
  /** Casts by spell name (lower case) in the newest combat log, or null when no log can be used. */
  casts: Map<string, number> | null;
  /** The log is too short to say what you never cast (`tooShortToTell`). */
  castsShort?: boolean;
  /** All the points the character had at its last save, spent and unspent; null or absent when not sent. */
  held?: number | null;
  /** The abilities that killed you most in synced battlegrounds. */
  killers: { ability: string; count: number }[];
}

const SHOWN = 6;
const list = (items: string[]): string =>
  items.length > SHOWN ? `${items.slice(0, SHOWN).join(", ")} and ${items.length - SHOWN} more` : items.join(", ");

/** What the character's own data says about these talents, for any goal. */
function buildLines(data: OwnTalentData): string[] {
  const { tree, recorded, spells, casts } = data;
  // The coach's minimum: under it, "did not cast it" says nothing about you.
  const short =
    data.castsShort ?? (casts !== null && [...casts.values()].reduce((n, c) => n + c, 0) < NEVER_CAST_MIN_CASTS);
  if (!tree || !recorded) return [];
  const out: string[] = [];
  // Points are free only against what the character holds, never against the tree's maximum.
  const used = spent(recorded);
  if (data.held !== null && data.held !== undefined && data.held > used) {
    out.push(`${pointsWords(used, data.held, tree.cap)}.`);
  }
  const half: string[] = [];
  const taken: string[] = [];
  const active = new Map(spells.filter((s) => !s.passive).map((s) => [s.name.toLowerCase(), s]));
  for (const [key, pick] of Object.entries(recorded)) {
    const node = tree.nodes.get(Number(key));
    if (!node || pick.rank <= 0) continue;
    const max = maxRank(node, pick.entry);
    if (pick.rank < max) half.push(`${node.name} ${pick.rank}/${max}`);
    const spell = active.get(node.name.toLowerCase());
    if (!spell) continue;
    if (!spell.keys.length && !spell.macros.length && !spell.actionSlots.length) {
      taken.push(`You took ${node.name}, but it is on no key, macro or action bar.`);
    } else if (casts) {
      const n = casts.get(node.name.toLowerCase()) ?? 0;
      if (n) taken.push(`You took ${node.name}: cast ${n} times in your newest combat log.`);
      else if (!short) taken.push(`You took ${node.name} but did not cast it in your newest combat log.`);
    }
  }
  if (half.length) out.push(`Not filled: ${list(half)}. Finishing one, or moving those points, is the first thing to weigh.`);
  out.push(...taken.slice(0, SHOWN));
  return out;
}

/** The saved plan named for this goal against what the character runs now. */
function planLines(goal: Goal, data: OwnTalentData): string[] {
  const info = GOALS.find((g) => g.id === goal);
  const plan = info ? data.plans.find((p) => p.tree === data.tree?.id && info.plan.test(p.name)) : undefined;
  if (!plan) {
    return [`No saved plan is named for this yet. Put “${goal}” in a plan's name when you save it and it is compared here.`];
  }
  if (!data.tree || !data.recorded) return [`Your plan “${plan.name}” looks made for this.`];
  const diff = comparePicks(data.tree, data.recorded, plan.picks);
  if (!diff.length) return [`You are running your “${plan.name}” plan.`];
  return [`To switch to your “${plan.name}” plan: ${list(diff.map((d) => `${d.name} ${d.a} to ${d.b}`))}.`];
}

export function goalLines(goal: Goal, data: OwnTalentData): string[] {
  const out = [...planLines(goal, data), ...buildLines(data)];
  if (goal === "pvp" && data.killers.length) {
    out.push(
      `What killed you most in synced battlegrounds: ${data.killers
        .slice(0, 3)
        .map((k) => `${k.ability} (${k.count})`)
        .join(", ")}. Read your defensive and control tooltips against these.`,
    );
  }
  return out;
}

export function allGoalLines(data: OwnTalentData): Record<Goal, string[]> {
  return Object.fromEntries(GOALS.map((g) => [g.id, goalLines(g.id, data)])) as Record<Goal, string[]>;
}
