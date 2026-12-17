/**
 * "What to change" for a SimulationCraft run (M28-13): one profileset for each
 * gear upgrade the twink report lists and each saved talent plan, so one run
 * compares them all against the profile. Standard SimulationCraft
 * `profileset."name"+=option` lines; every value is a number.
 */

import type { TwinkView } from "./character";
import { oneDecimal } from "./character";
import type { SavedTalentPlan, Tree } from "./talentplan";

/** Client slot number to simc's option word (the local tool's `simc_format.toml` `[slots]`). */
const SLOTS: Record<number, string> = {
  1: "head", 2: "neck", 3: "shoulder", 5: "chest", 6: "waist", 7: "legs", 8: "feet", 9: "wrist", 10: "hands",
  11: "finger1", 12: "finger2", 13: "trinket1", 14: "trinket2", 15: "back", 16: "main_hand", 17: "off_hand", 18: "ranged",
};

export interface SimChange {
  name: string;
  /** What changes, and why it is worth trying. */
  what: string;
  why: string;
  lines: string[];
}

const label = (text: string): string => text.replace(/[^A-Za-z0-9 _-]/g, "").trim().slice(0, 48) || "change";
const whole = (n: number | null): n is number => n !== null && Number.isInteger(n) && n > 0;

export function gearChanges(view: TwinkView): SimChange[] {
  return view.rows
    .filter((r) => r.verdict === "upgrade" && r.best && whole(r.best.itemId) && SLOTS[r.slot])
    .sort((a, b) => (b.gap ?? 0) - (a.gap ?? 0))
    .map((r, i) => {
      const item = r.best as NonNullable<typeof r.best>;
      // The number keeps names apart once they are cut and cleaned.
      const name = `${label(`${SLOTS[r.slot] as string} ${item.name}`)} g${i + 1}`;
      const bonus = whole(item.suffixId) ? `,bonus_id=${item.suffixId}` : "";
      const lines = [`profileset."${name}"+=${SLOTS[r.slot] as string}=,id=${item.itemId as number}${bonus}`];
      // A two-hand weapon takes the off hand with it.
      if (item.twoHand && r.slot === 16) lines.push(`profileset."${name}"+=off_hand=`);
      return {
        name,
        what: `${r.slotName}: ${r.worn?.name ?? "nothing"} to ${item.name}`,
        why: `+${oneDecimal(r.gap)} score by your weights${item.stats ? ` (${item.stats})` : ""}.`,
        lines,
      };
    });
}

export function talentChanges(tree: Tree | null, plans: SavedTalentPlan[]): SimChange[] {
  if (!tree) return [];
  return plans
    .filter((p) => p.tree === tree.id)
    .flatMap((plan, i) => {
      const ranks = Object.entries(plan.picks).flatMap(([node, pick]) => {
        const entries = tree.nodes.get(Number(node))?.entries ?? [];
        const entry = pick.entry ?? (entries.length === 1 ? (entries[0]?.id ?? null) : null);
        return whole(entry) && whole(pick.rank) ? [`${entry}:${pick.rank}`] : [];
      });
      if (!ranks.length || ranks.length !== Object.keys(plan.picks).length) return [];
      const name = `${label(`talents ${plan.name}`)} t${i + 1}`;
      return [
        {
          name,
          what: `Talents: your saved plan ${plan.name}`,
          why: "Shows whether this build beats the one in your profile.",
          lines: [`profileset."${name}"+=class_talents=${ranks.join("/")}`],
        },
      ];
    });
}

export function withChanges(profile: string, changes: SimChange[]): string {
  return changes.length ? `${profile}\n\n${changes.flatMap((c) => c.lines).join("\n")}` : profile;
}
