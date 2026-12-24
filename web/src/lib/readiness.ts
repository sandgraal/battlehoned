/**
 * Bracket readiness (M26-10): `char twink` on the web, as ADR-0050 decision 7
 * words it: for each slot, the worn item against the bracket's best, where
 * the best comes from, and its level or quest gate, with Wowhead and
 * ForeverTwinking links. Built from the synced `char twink` report only.
 *
 * Every figure is the report's: the slot's `verdict` and `gap`, the
 * candidates' `score`, `required_level` and `sources`. The one figure this
 * page adds is the readiness percentage, and it is plain arithmetic on the
 * report's own numbers (see `readinessPercent`). The best item's per-slot
 * mapping is `twinkView`'s (M26-12), reused so both pages show an item the
 * same way.
 */

import { MAIN_LEFT_WORDS, OFF_LEFT_WORDS, ONE_HAND_WORDS, SLOT_PAIRS, arr, handsOf, keepLeftWords, keepWords, keptOver, offPairWords, pairWords, shareReport, nsToIso, num, rec, recs, shown, twinkView, upgradeTotals, type TwinkCandidate, type UpgradeSlot } from "./character";
import { siteUrl, wowheadItem } from "./links";
import type { CharTwinkReport } from "./reports";

export type ReadinessVerdict =
  /** A listed item scores more than the worn one (or the slot is empty). */
  | "upgrade"
  /** No listed item scores more than the worn one. */
  | "best"
  /** The worn item is not scored, so the gap is not known. */
  | "unknown"
  /** No item in the game tables fits this slot for the bracket. */
  | "none";

export interface QuestGate {
  name: string;
  level: number | null;
}

export interface Gate {
  /** The best item's required level, when it asks more than level 1. */
  level: number | null;
  /** Quests that reward or hand over the best item, as the report lists them. */
  quests: QuestGate[];
  bindsOnPickup: boolean;
}

export interface ReadinessItem extends TwinkCandidate {
  /** Wowhead's page for the item: the report's address if it is Wowhead's, else built from the id. */
  wowheadUrl: string | null;
  /** The worn item needs a level above the bracket's, so it counts as nothing (the report's `above_cap`). */
  aboveCap: boolean;
}

export interface ReadinessSlot {
  slot: number;
  slotName: string;
  verdict: ReadinessVerdict;
  worn: ReadinessItem | null;
  /** Why the worn item has no score, in the report's words. */
  unscored: string | null;
  /** The worn score is its random suffix's alone: the game tables have no row for the item. */
  fromSuffix: boolean;
  best: ReadinessItem | null;
  /** How much more the best scores; 0 for a slot at its best, null when unknown. */
  gap: number | null;
  words: string | null;
  gate: Gate | null;
  /** Where the best item comes from, in the report's words; null when the report read no sources. */
  from: string | null;
  /** What the steps take for a hand in place of its best: the one-hander that
   *  with an off hand adds more than the two-handed best, or the off hand that
   *  can be worn with it (`handsOf`); else null. */
  oneHand: { item: ReadinessItem; gain: number; gate: Gate; from: string | null } | null;
  /** Said of a one-handed best that stands over a two-hander because the off hand keeps what is worn. */
  keeps: string | null;
}

export interface ReadinessView {
  bracket: number | null;
  level: number | null;
  weights: string | null;
  words: string | null;
  planner: string | null;
  plannerAbsent: string | null;
  /** Whole percent, rounded down; null when no slot can be scored. */
  percent: number | null;
  /** Slots counted in the percentage: an upgrade or a slot at its best. */
  scored: number;
  atBest: number;
  upgrades: number;
  unknown: number;
  none: number;
  totalGap: number;
  /** The hand whose upgrade gets no step, because the other side was chosen; else null. */
  leftOut: 16 | 17 | null;
  slots: ReadinessSlot[];
  /** Why the report could not say where items come from, once for the page. */
  sourcesAbsent: string | null;
  /** When the game saved the file the report read. */
  savedAt: string | null;
  /** When the lab-addon kept the gear from an earlier session: the gear's own time
   *  (`savedAt` is then the file's save, which is later). Null when not kept
   *  and for a report from an older battlehoned. */
  keptAt: string | null;
  tablesBuild: string | null;
  notes: string[];
}

const VERDICTS: Record<string, ReadinessVerdict> = {
  better: "upgrade",
  best: "best",
  not_scored: "unknown",
  no_candidates: "none",
};

function withWowhead(c: TwinkCandidate | null, raw: unknown): ReadinessItem | null {
  if (c === null) return null;
  const url = siteUrl(rec(raw).wowhead, "wowhead") ?? wowheadItem(c.itemId);
  // A listed item's name comes without its random suffix, and the same item with
  // another suffix is another item: the suffix is part of what it is called.
  const suffix = shown(rec(rec(raw).suffix).name);
  const name = suffix && !c.name.endsWith(suffix) ? `${c.name} ${suffix}` : c.name;
  return { ...c, name, wowheadUrl: url, aboveCap: rec(raw).above_cap === true };
}

/** The quests among an item's sources: `quest` rewards it, `quest_item` hands it over. */
export function questGates(sources: unknown): QuestGate[] {
  return recs(sources)
    .filter((s) => s.kind === "quest" || s.kind === "quest_item")
    .map((s) => ({ name: shown(s.name) ?? `Quest ${num(s.id) ?? "?"}`, level: num(s.level) }));
}

export function gateOf(candidate: unknown): Gate {
  const c = rec(candidate);
  const required = num(c.required_level);
  return {
    // A required level of 1 asks nothing more than 0 does (the local tool's words).
    level: required !== null && required > 1 ? required : null,
    quests: questGates(c.sources),
    bindsOnPickup: c.binds_on_pickup === true,
  };
}

/**
 * The readiness percentage: of the score the bracket's best items add up to
 * in the slots that can be compared, how much the worn items already hold.
 * `100 × (1 − Σ gap ÷ Σ top)`, over slots that are an upgrade or at their
 * best. A slot's top is the best item's score for an upgrade, and the larger
 * of the best's and the worn item's for a slot at its best; the gap is the
 * report's. A worn item that needs a level above the bracket's counts as
 * nothing, as the twink report counts it, so it never lifts the top. A slot
 * whose worn item is not scored, or that has no candidate, is left out and
 * counted apart. Rounded down, so 100 means every compared slot is at its
 * best. Null when no slot can be compared.
 */
export function readinessPercent(slots: Pick<ReadinessSlot, "verdict" | "gap" | "best" | "worn">[]): number | null {
  let best = 0;
  let gap = 0;
  let counted = 0;
  for (const s of slots) {
    const top = slotTop(s);
    if (top === null) continue;
    counted += 1;
    best += top;
    gap += s.verdict === "upgrade" ? Math.min(s.gap ?? top, top) : 0;
  }
  if (counted === 0 || best <= 0) return null;
  return Math.floor(100 * (1 - gap / best) + 1e-9);
}

/** A slot's top score for the percentage, or null when the slot is not compared. */
function slotTop(s: Pick<ReadinessSlot, "verdict" | "best" | "worn">): number | null {
  if (s.verdict !== "upgrade" && s.verdict !== "best") return null;
  const bestScore = s.best?.score ?? 0;
  const wornScore = s.worn && !s.worn.aboveCap ? (s.worn.score ?? 0) : 0;
  const top = s.verdict === "upgrade" ? bestScore : Math.max(bestScore, wornScore);
  return top > 0 ? top : null;
}

/**
 * Why a character is set against the list it is (M30-15): lists of the best
 * gear exist for levels 19, 29, 39, 49 and 59 only, and a character between
 * two is compared with the next one up by default, a level 60 one with 59.
 * Null when the level is the list's own, or either is unknown.
 */
export function levelNote(level: number | null, bracket: number | null): string | null {
  if (level === null || bracket === null || level === bracket) return null;
  if (level < bracket) {
    return (
      `Level ${level} is compared with the level ${bracket} list. Lists exist for levels 19, 29, 39, 49 and 59, ` +
      "and a character between two is compared with the next one up unless you choose another."
    );
  }
  return `Level ${level} is above the level ${bracket} list it is compared with; no list goes past level 59.`;
}

export function readinessView(report: CharTwinkReport): ReadinessView {
  const shared = shareReport(report);
  const tv = twinkView(shared);
  const body = rec(shared);
  const t = rec(body.twink);
  const sourced = t.sources_read === true;
  const raw = new Map(recs(t.slots).map((s) => [num(s.slot), s]));
  const slots = tv.rows.map((row): ReadinessSlot => {
    const s = raw.get(row.slot) ?? {};
    // A blocked slot is not compared, whatever an older report says of it.
    const verdict = row.blocked ? "unknown" : (VERDICTS[String(s.verdict)] ?? "unknown");
    const candidates = arr(s.candidates);
    const bestRaw = candidates[0];
    const worn = withWowhead(row.worn, s.worn);
    const best = withWowhead(row.best, bestRaw);
    const gap = num(s.gap);
    return {
      slot: row.slot,
      slotName: row.slotName,
      verdict,
      worn,
      unscored: worn && worn.score === null ? shown(rec(s.worn).unscored) : null,
      fromSuffix: worn !== null && worn.score !== null && rec(s.worn).from_suffix === true,
      best,
      gap: verdict === "upgrade" ? (gap !== null && gap > 0 ? gap : null) : verdict === "best" ? 0 : null,
      words: row.words,
      gate: bestRaw === undefined ? null : gateOf(bestRaw),
      from: sourced && best ? best.source : null,
      oneHand: null,
      keeps: null,
    };
  });
  const upgrades = slots.filter((s) => s.verdict === "upgrade");
  const totals = upgrades.map((s): UpgradeSlot => ({
    slot: s.slot,
    gap: s.gap ?? 0,
    best: s.best,
    candidates: tv.rows.find((r) => r.slot === s.slot)?.candidates ?? [],
    empty: s.worn === null,
  }));
  const mainSlot = slots.find((s) => s.slot === 16);
  const over = keptOver(tv.rows.find((r) => r.slot === 16), tv.rows.find((r) => r.slot === 17));
  if (mainSlot?.best && over) mainSlot.keeps = keepWords(mainSlot.best.name, over.name);
  const main = upgrades.find((s) => s.slot === 16);
  const hands = handsOf(
    totals.find((u) => u.slot === 16),
    totals.find((u) => u.slot === 17),
  );
  const leftOut = hands === null ? null : hands.dropOff ? 17 : hands.oneHand === null ? 16 : hands.offHand === null ? 17 : null;
  // What the steps take for a hand in place of its best.
  const instead = (slot: ReadinessSlot, place: number) => {
    const view = tv.rows.find((r) => r.slot === slot.slot)?.candidates[place];
    const rawOne = arr(raw.get(slot.slot)?.candidates)[place];
    const item = withWowhead(view ?? null, rawOne);
    if (item && typeof view?.gain === "number") {
      slot.oneHand = { item, gain: view.gain, gate: gateOf(rawOne), from: sourced ? item.source : null };
    }
  };
  const off = upgrades.find((s) => s.slot === 17);
  if (main && hands && hands.oneHand !== null) instead(main, hands.oneHand);
  if (off && hands && hands.offHand !== null && hands.offHand > 0) instead(off, hands.offHand);
  return {
    bracket: num(t.bracket),
    level: num(t.level),
    weights: tv.weights,
    words: tv.words,
    planner: siteUrl(t.planner, "forevertwinking"),
    plannerAbsent: shown(t.planner_absent),
    percent: readinessPercent(slots),
    scored: slots.filter((s) => slotTop(s) !== null).length,
    atBest: slots.filter((s) => s.verdict === "best").length,
    ...upgradeTotals(totals),
    leftOut,
    unknown: slots.filter((s) => s.verdict === "unknown").length,
    none: slots.filter((s) => s.verdict === "none").length,
    slots,
    sourcesAbsent: sourced ? null : (shown(t.sources_absent) ?? "the report read no item sources"),
    savedAt: nsToIso(body.mtime_ns),
    keptAt: body.gear_kept === true ? nsToIso(body.gear_gathered_at_ns) : null,
    tablesBuild: shown(t.tables_build),
    notes: tv.notes,
  };
}

/**
 * A slot as its row says it, so that the gaps a player adds up are the total:
 * the main hand names the one-hander the steps chose, and a hand that is not
 * counted shows no gap. `note` says why.
 */
export function shownSlot(view: ReadinessView, s: ReadinessSlot): { slot: ReadinessSlot; note: string | null } {
  const hands = [16, 17].every((n) => view.slots.some((x) => x.slot === n && x.verdict === "upgrade"));
  const main = view.slots.find((x) => x.slot === 16);
  // A one-hander over the two-handed best, with the off hand as it is.
  const alone = hands && view.leftOut === 17 ? (main?.oneHand?.item.name ?? null) : null;
  if (hands && s.slot === view.leftOut) {
    const note = s.slot === 16 ? MAIN_LEFT_WORDS : alone === null ? OFF_LEFT_WORDS : keepLeftWords(alone);
    return { slot: { ...s, gap: null }, note };
  }
  if (hands && s.oneHand && s.best) {
    const { item, gain, gate, from } = s.oneHand;
    const slot = { ...s, best: item, gap: gain, gate, from, words: null };
    if (s.slot === 16) return { slot, note: alone === null ? pairWords(s.best.name, item.name) : keepWords(item.name, s.best.name) };
    return { slot, note: offPairWords(s.best.name, main?.oneHand?.item.name ?? "the one-hander", item.name) };
  }
  return { slot: s, note: s.keeps };
}

// ─── what to do next ─────────────────────────────────────────────────────────

export interface NextStep {
  slot: number;
  slotName: string;
  item: ReadinessItem;
  gain: number;
  /** The character's level meets the item's required level (or none is asked). */
  now: boolean;
  gate: Gate | null;
  from: string | null;
  /** The paired slot that wants the same item: one step, "two of these" (M31-10). */
  also: { slot: number; slotName: string } | null;
  /** The paired slot already wears one. */
  another: boolean;
  /** A place to get it is known: `from` names it. */
  known: boolean;
  /** The player can act on it: a place is known, or it can be traded. */
  obtainable: boolean;
}

/** The same item and random suffix. */
function same(a: ReadinessItem | null, b: ReadinessItem): boolean {
  return a !== null && a.itemId === b.itemId && a.suffixId === b.suffixId;
}

/** A pair's two steps for the same item made one, and a step for an item the paired slot wears marked. */
function twoOf(view: ReadinessView, steps: NextStep[]): NextStep[] {
  const out: NextStep[] = [];
  for (const step of [...steps].sort((a, b) => a.slot - b.slot)) {
    const partner = SLOT_PAIRS.flatMap(([a, b]) => (step.slot === a ? [b] : step.slot === b ? [a] : []))[0];
    const at = out.findIndex((o) => o.slot === partner && same(o.item, step.item));
    const first = out[at];
    if (first) {
      out[at] = { ...first, gain: Math.round((first.gain + step.gain) * 100) / 100, also: { slot: step.slot, slotName: step.slotName } };
    } else {
      const worn = view.slots.find((s) => s.slot === partner)?.worn ?? null;
      out.push({ ...step, another: same(worn, step.item) });
    }
  }
  return out;
}

/**
 * The upgrades: a weapon for an empty main hand first, then the ones you can
 * wear now, among them the ones you can go and get (a place is known, or it
 * can be traded), then the biggest gain first. In the hands, a two-hander or a one-hander
 * with an off hand, never both: the same choice as the totals (`handsOf`).
 */
export function nextSteps(view: ReadinessView): NextStep[] {
  const weaponFirst = view.slots.some((s) => s.slot === 16 && s.worn === null);
  const first = (s: NextStep) => weaponFirst && s.slot === 16 && s.now;
  const steps = view.slots
    .flatMap((s): NextStep[] => {
      if (s.verdict !== "upgrade" || !s.best || s.gap === null) return [];
      // Only while the hand it gives way to is still among the upgrades.
      if (s.slot === view.leftOut && view.slots.some((o) => o.slot === 16 + 17 - s.slot && o.verdict === "upgrade")) return [];
      const { item, gain, gate, from } = s.oneHand ?? { item: s.best, gain: s.gap, gate: s.gate, from: s.from };
      const need = gate?.level ?? null;
      const now = need === null || view.level === null || need <= view.level;
      const known = item.kinds.length > 0;
      const obtainable = known || !item.binds;
      return [{ slot: s.slot, slotName: s.slotName, item, gain, now, gate, from, also: null, another: false, known, obtainable }];
    });
  return twoOf(view, steps).sort(
      (a, b) =>
        Number(first(b)) - Number(first(a)) ||
        Number(b.now) - Number(a.now) ||
        Number(b.obtainable) - Number(a.obtainable) ||
        b.gain - a.gain ||
        a.slot - b.slot,
    );
}

/**
 * The percentage the page would show after these steps, by the same
 * arithmetic. With a two-handed weapon among them the off hand cannot be
 * compared, so it is left out, a worn one included. When a one-handed weapon
 * replaces a two-handed one, the off hand is compared again: what is in it (as
 * a rule nothing) against the best listed for it, and left out when either has
 * no score.
 */
export function percentAfter(view: ReadinessView, steps: NextStep[]): number | null {
  const done = new Set(steps.flatMap((s) => (s.also ? [s.slot, s.also.slot] : [s.slot])));
  const main = steps.find((s) => s.slot === 16);
  return readinessPercent(
    view.slots.map((s) => {
      // With a one-hander for the step, the slot's top is that weapon's score.
      if (s.slot === 16 && main && !main.item.twoHand) return { ...s, verdict: "best" as const, gap: 0, best: main.item };
      // The step's item, which for a hand need not be the slot's best.
      const got = steps.find((x) => x.slot === s.slot || x.also?.slot === s.slot);
      if (done.has(s.slot)) return { ...s, verdict: "best" as const, gap: 0, best: got?.item ?? s.best };
      if (s.slot !== 17 || main === undefined) return s;
      if (main.item.twoHand) return { ...s, verdict: "unknown" as const, gap: null };
      return s.words === ONE_HAND_WORDS ? freedOffHand(s) : s;
    }),
  );
}

/** The off hand once the two-handed weapon that blocked it is gone. */
function freedOffHand(s: ReadinessSlot): ReadinessSlot {
  const best = s.best?.score ?? null;
  const worn = s.worn && !s.worn.aboveCap ? s.worn.score : 0;
  if (best === null || worn === null) return s;
  const gap = Math.round((best - worn) * 100) / 100;
  return gap > 0 ? { ...s, verdict: "upgrade", gap } : { ...s, verdict: "best", gap: 0 };
}
