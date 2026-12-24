/**
 * The choices for planning twink gaps (M28-13): what to aim for, where the
 * item may come from, and which slots. They re-order and filter the items the
 * twink report already lists for each slot (its best few by the weights), and
 * hand back the same `TwinkView` the gear draws. Pure functions.
 */

import { OFF_HAND_UNSCORED_WORDS, SLOT_PAIRS, conflicts, upgradeTotals, type TwinkCandidate, type TwinkRow, type TwinkView, bestPair } from "./character";

export const AIMS = [
  { id: "score", label: "Best score", unit: "score", stats: null },
  { id: "survival", label: "Survival (stamina)", unit: "stamina", stats: /^stamina$/ },
  { id: "power", label: "Damage", unit: "damage stats", stats: /damage|spell_power|attack_power|^strength$|^agility$/ },
  { id: "healing", label: "Healing and mana", unit: "healing and mana stats", stats: /healing|^intellect$|^spirit$|mana_regen/ },
] as const;

export type AimId = (typeof AIMS)[number]["id"];

export const SOURCES = [
  { id: "any", label: "Anywhere" },
  { id: "trade", label: "Can be traded or bought from players" },
  { id: "quest", label: "Quests" },
  { id: "vendor", label: "Vendors" },
  { id: "drop", label: "Drops and chests" },
] as const;

export type SourceId = (typeof SOURCES)[number]["id"];

export const SLOT_GROUPS = [
  { id: "all", label: "All slots", slots: null },
  { id: "armour", label: "Armour", slots: [1, 3, 5, 6, 7, 8, 9, 10] },
  { id: "jewellery", label: "Neck, back, rings, trinkets", slots: [2, 11, 12, 13, 14, 15] },
  { id: "weapons", label: "Weapons", slots: [16, 17, 18] },
] as const;

export type SlotGroupId = (typeof SLOT_GROUPS)[number]["id"];

export interface TwinkChoice {
  aim: AimId;
  source: SourceId;
  slots: SlotGroupId;
  /** Only items the character's level can wear now. */
  now: boolean;
}

export const DEFAULT_CHOICE: TwinkChoice = { aim: "score", source: "any", slots: "all", now: false };

const KINDS: Record<Exclude<SourceId, "any" | "trade">, string[]> = {
  quest: ["quest", "quest_item"],
  vendor: ["vendor"],
  drop: ["drop", "object", "container"],
};

/** The aims some listed item has stats for. */
export function aimsOf(view: TwinkView): (typeof AIMS)[number][] {
  const names = view.rows.flatMap((r) => r.candidates.flatMap((c) => Object.keys(c.amounts)));
  return AIMS.filter((a) => a.stats === null || names.some((n) => a.stats.test(n)));
}

/** The sources worth offering: trade always, the rest only when the report knows sources. */
export function sourcesOf(view: TwinkView): (typeof SOURCES)[number][] {
  const kinds = new Set(view.rows.flatMap((r) => r.candidates.flatMap((c) => c.kinds)));
  return SOURCES.filter((s) => s.id === "any" || s.id === "trade" || KINDS[s.id].some((k) => kinds.has(k)));
}

function measure(c: TwinkCandidate, aim: AimId): number | null {
  const stats = AIMS.find((a) => a.id === aim)?.stats;
  if (!stats) return c.score;
  return Object.entries(c.amounts).reduce((n, [name, v]) => (stats.test(name) ? n + v : n), 0);
}

/**
 * A worn item's figure for the aim, or null when it is not known. An item
 * with no stats listed has none only when it scores 0; else its stats are the
 * listed candidate that is the same item and suffix, and unknown when there is
 * none. An unscored item's stats are not known, whatever the aim.
 */
function wornMeasure(row: TwinkRow, worn: TwinkCandidate, aim: AimId): number | null {
  if (worn.score === null) return null;
  if (aim === "score" || worn.score === 0 || Object.keys(worn.amounts).length > 0) return measure(worn, aim);
  const same = row.candidates.find((c) => c.itemId === worn.itemId && c.suffixId === worn.suffixId);
  return same ? measure(same, aim) : null;
}

function allowed(c: TwinkCandidate, choice: TwinkChoice, level: number | null): boolean {
  if (choice.now && level !== null && (c.requiredLevel ?? 0) > level) return false;
  if (choice.source === "any") return true;
  if (choice.source === "trade") return !c.binds;
  return KINDS[choice.source].some((k) => c.kinds.includes(k));
}

/** `offHand`: the off hand's row, whose worn item a two-handed weapon also replaces. */
function rowFor(row: TwinkRow, offHand: TwinkRow | null, choice: TwinkChoice, level: number | null): TwinkRow {
  const listed = row.candidates.filter((c) => allowed(c, choice, level));
  // With the default choice the report's own order, verdict and gap stand.
  if (choice.aim === "score" && choice.source === "any" && !choice.now) return row;
  // As the report counts: nothing worn, or an item above the bracket's level, is zero.
  const figure = (r: TwinkRow | null): number | null =>
    !r?.worn || r.worn.aboveCap ? 0 : wornMeasure(r, r.worn, choice.aim);
  const main = figure(row);
  const other = figure(offHand);
  const gainOf = (c: TwinkCandidate): number | null => {
    const off = c.twoHand ? other : 0;
    return main === null || off === null ? null : Math.round(((measure(c, choice.aim) ?? 0) - main - off) * 100) / 100;
  };
  // What adds the most first, an unknown gain last.
  const candidates = listed
    .map((c) => ({ ...c, gain: gainOf(c) }))
    .sort((a, b) => Number(a.gain === null) - Number(b.gain === null) || (b.gain ?? 0) - (a.gain ?? 0) || (b.score ?? 0) - (a.score ?? 0));
  const best = candidates[0] ?? null;
  if (!best) return { ...row, candidates, best, gap: null, verdict: "unknown", words: "no listed item matches your choices" };
  if (row.blocked) return { ...row, candidates, best, gap: null, verdict: "unknown" };
  const gain = best.gain;
  if (gain === null) return { ...row, candidates, best, gap: null, verdict: "unknown", words: "the worn item is not scored, so the gain is not known" };
  // An off hand that is not scored leaves a two-hander's gain unknown, one the
  // report cut from the list included.
  if (gain <= 0 && other === null && (row.twoHandOpen || candidates.some((c) => c.twoHand))) {
    return { ...row, candidates, best, gap: null, verdict: "unknown", words: OFF_HAND_UNSCORED_WORDS };
  }
  return gain > 0
    ? { ...row, candidates, best, gap: gain, verdict: "upgrade", words: null }
    : { ...row, candidates, best, gap: null, verdict: "best", words: "nothing listed beats what you wear under these choices" };
}

/** As `twink._share_hands`, over the rows the choice made. */
function shareHands(bySlot: Map<number, TwinkRow>, offHand: TwinkRow | null, choice: TwinkChoice, level: number | null): void {
  const main = bySlot.get(16);
  const off = bySlot.get(17);
  if (!main?.best || !off?.best || main.best.twoHand || !conflicts(main.best, off.best)) return;
  const { one, other } = bestPair(main.candidates.filter((c) => !c.twoHand), off.candidates, main.worn !== null);
  if (other) bySlot.set(16, rowFor({ ...main, candidates: main.candidates.filter((c) => !conflicts(c, other)) }, offHand, choice, level));
  if (one) bySlot.set(17, rowFor({ ...off, candidates: off.candidates.filter((c) => !conflicts(c, one)) }, null, choice, level));
}

/** A one-of-a-kind item that is the best of both slots of a pair stays with the one it adds more to (`twink._share_pairs`). */
function sharePairs(rows: TwinkRow[], offHand: TwinkRow | null, choice: TwinkChoice, level: number | null): TwinkRow[] {
  const bySlot = new Map(rows.map((r) => [r.slot, r]));
  for (const [first, second] of SLOT_PAIRS) {
    if (first === 16) shareHands(bySlot, offHand, choice, level);
    let a = bySlot.get(first);
    let b = bySlot.get(second);
    while (a?.best && b?.best && !a.best.twoHand && conflicts(a.best, b.best)) {
      const [winner, loser]: [TwinkRow, TwinkRow] = (a.gap ?? -Infinity) >= (b.gap ?? -Infinity) ? [a, b] : [b, a];
      const taken = winner.best as TwinkCandidate;
      const left = loser.candidates.filter((c) => !conflicts(c, taken));
      const again = rowFor({ ...loser, candidates: left }, loser.slot === 16 ? offHand : null, choice, level);
      bySlot.set(loser.slot, again);
      // With the default choice `rowFor` keeps the report's own best, which the report already shared.
      if (again.best && conflicts(again.best, taken)) break;
      a = bySlot.get(first);
      b = bySlot.get(second);
    }
  }
  return rows.map((r) => bySlot.get(r.slot) as TwinkRow);
}

export function planTwink(view: TwinkView, choice: TwinkChoice, level: number | null): TwinkView {
  const only: readonly number[] | null = SLOT_GROUPS.find((g) => g.id === choice.slots)?.slots ?? null;
  const offHand = view.rows.find((r) => r.slot === 17) ?? null;
  const rows = sharePairs(
    view.rows
      .filter((r) => only === null || only.includes(r.slot))
      .map((r) => rowFor(r, r.slot === 16 ? offHand : null, choice, level)),
    offHand,
    choice,
    level,
  );
  const upgrades = rows.filter((r) => r.verdict === "upgrade");
  return {
    ...view,
    rows,
    ...upgradeTotals(upgrades.map((r) => ({ ...r, gap: r.gap ?? 0, empty: r.worn === null }))),
  };
}
