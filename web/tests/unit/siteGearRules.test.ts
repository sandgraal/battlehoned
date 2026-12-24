import { NextSteps } from "@/components/readiness/Readiness";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BracketChoice } from "@/components/character/Gear";
import { LookupReadinessView } from "@/components/readiness/Lookup";
import { ReadinessBlock } from "@/components/readiness/Readiness";
import type { LookupItem, LookupView } from "@/lib/blizzard";
import { EFFECT_WORDS, EFFECTS_TOO, OFF_HAND_UNSCORED_WORDS, OFF_LEFT_WORDS, handsOf, handsRows, keptOver, offPairWords, pairWords, sharePairs, AUCTION_WORDS, ONE_HAND_WORDS, OTHER_SIDE_NOTE, UNKNOWN_WORDS, sourceWords, conflicts, twinkView, upgradeTotals } from "@/lib/character";
import type { TwinkRow } from "@/lib/character";
import type { TwinkSlot } from "@/generated/reports";
import { BLIZZARD_SLOT, lookupReadiness, lookupReport, type LookupReadinessReady } from "@/lib/lookupReadiness";
import { nextSteps, percentAfter, readinessPercent, readinessView, shownSlot, type ReadinessItem, type ReadinessSlot, type ReadinessView } from "@/lib/readiness";
import { loadTable } from "@/lib/twinkTable";
import { DEFAULT_CHOICE, planTwink } from "@/lib/twinkplan";

// The gear rules of `battlehoned char upgrades` (M30-22) on the site's own lists
// (M30-27). The characters are CONSTRUCTED: an Undead warlock wearing items of
// the recorded tables of 1.60.1.71542, set against its level 29 lists.

const BUILD = "1.60.1.71542";
const ICICLE_ROD = 2950; // two-handed, scores 19.6
const ROYAL_DAGGER = 281297; // one-handed, 19.6
const TOOTHPICK = 276888; // one-handed, 17.1
const ORB = 249394; // off hand, 9.4
const INSIGNIA = 18851; // Insignia of the Horde: no counted stat
const GOGGLES = 4368; // Flying Tiger Goggles: spirit 4, stamina 4

function item(slot: keyof typeof BLIZZARD_SLOT, itemId: number): LookupItem {
  return {
    slot,
    slotName: slot,
    itemId,
    name: null,
    quality: "uncommon",
    itemLevel: null,
    enchantments: [],
    wowhead: null,
    bonusIds: null,
  };
}

const view = (items: LookupItem[]) =>
  ({ name: "Constructed", level: 29, classId: 9, raceId: 5, items }) as unknown as LookupView;

/** `scored`: scores CONSTRUCTED over the table's, by item id. */
function report(items: LookupItem[], scored: Record<number, number> = {}) {
  const table = loadTable(9, 5, { brackets: [29], itemIds: items.map((i) => i.itemId as number), builds: [BUILD] });
  const scope = table.builds[BUILD]?.scopes[0];
  if (!scope) throw new Error("no scope");
  for (const [id, score] of Object.entries(scored)) {
    const t = scope.items[id];
    if (t) scope.items[id] = { ...t, score };
  }
  return lookupReport(view(items), items, BUILD, scope, 29, "asked", table);
}

function slot(items: LookupItem[], n: number, scored: Record<number, number> = {}) {
  const s = report(items, scored).twink.slots.find((x) => x.slot === n);
  if (!s) throw new Error(`no slot ${n}`);
  return s;
}

const PAIR = [item("MAIN_HAND", ROYAL_DAGGER), item("OFF_HAND", ORB)];

describe("two hands", () => {
  it("sets a two-hander against the main hand and off hand together, and ranks by that before cutting", () => {
    const main = slot(PAIR, 16);
    const first = main.candidates[0];
    expect(main.candidates).toHaveLength(5);
    for (const c of main.candidates) {
      expect(c.score_gain).toBe(Math.round((c.score - 19.6 - (c.two_hand ? 9.4 : 0)) * 100) / 100);
    }
    const gains = main.candidates.map((c) => c.score_gain as number);
    expect(gains).toEqual([...gains].sort((a, b) => b - a));
    expect(main.gap).toBe(first?.score_gain);
    expect(main.gap_words).toBe(`the best candidate scores ${main.gap} more than your main hand and off hand together`);
  });

  it("keeps the best one-handers, so they lead when the pair is strong (constructed off hand score)", () => {
    // By score alone the five best are all two-handed; against 19.6 + 30 none of them adds anything.
    expect(slot([], 16).candidates.every((c) => c.two_hand)).toBe(true);
    const main = slot(PAIR, 16, { [ORB]: 30 });
    expect(main.candidates[0]?.two_hand).toBe(false);
    expect(main.gap).toBe(0);
    expect(main.verdict).toBe("best");
    expect(main.gap_words).toBe("the worn item is as good as the best candidate, or better");
  });

  it("says so when a two-hander adds nothing to the pair (constructed off hand score)", () => {
    // 47.2 - 19.6 - 27.6 = 0.
    const main = slot(PAIR, 16, { [ORB]: 27.6 });
    expect(main.candidates[0]?.two_hand).toBe(true);
    expect([main.verdict, main.gap]).toEqual(["best", 0]);
    expect(main.gap_words).toBe("your main hand and off hand together are as good as any candidate, or better");
  });

  it("offers no off hand as a gain while a two-hander is worn", () => {
    const off = slot([item("MAIN_HAND", ICICLE_ROD)], 17);
    expect(off.verdict).toBe("not_scored");
    expect(off.gap).toBeNull();
    expect(off.gap_words).toBe(ONE_HAND_WORDS);
    expect(off.candidates.length).toBeGreaterThan(0);
    expect(off.candidates.every((c) => c.score_gain === null)).toBe(true);
  });

  it("never overstates a two-hander when the worn off hand cannot be scored", () => {
    // A random-suffix item whose suffix Blizzard did not name.
    const items = [item("MAIN_HAND", TOOTHPICK), item("OFF_HAND", 15972)];
    expect(slot(items, 17).worn?.score).toBeNull();
    const main = slot(items, 16);
    expect(main.candidates[0]?.two_hand).toBe(false);
    for (const c of main.candidates) expect(c.score_gain === null).toBe(c.two_hand);
    expect(main.gap).toBe(2.5);
  });

  it("claims no best over a two-hander of unknown gain, behind an off hand that is not scored", () => {
    // Royal Dagger 19.6 is as good as the best one-hander; the off hand's suffix is not named.
    const items = [item("MAIN_HAND", ROYAL_DAGGER), item("OFF_HAND", 15972)];
    const main = slot(items, 16);
    expect([main.verdict, main.gap, main.gap_words]).toEqual(["not_scored", null, OFF_HAND_UNSCORED_WORDS]);
    const r = report(items);
    const planned = planTwink(twinkView(r), { ...DEFAULT_CHOICE, now: true }, 29).rows.find((x) => x.slot === 16);
    expect([planned?.verdict, planned?.gap, planned?.words]).toEqual(["unknown", null, OFF_HAND_UNSCORED_WORDS]);
  });

  it("puts no two-hander and off hand in the same next steps", () => {
    const items = [item("MAIN_HAND", TOOTHPICK)];
    const r = lookupReadiness(view(items), 29);
    const steps = nextSteps((r as LookupReadinessReady).view);
    expect(steps.some((s) => s.item.twoHand)).toBe(true);
    expect(steps.some((s) => s.slot === 17)).toBe(false);
  });

  it("keeps both rules when the planner re-orders the gear", () => {
    const tv = twinkView(report(PAIR));
    const main = planTwink(tv, { ...DEFAULT_CHOICE, now: true }, 29).rows.find((r) => r.slot === 16);
    const best = main?.best;
    expect(main?.gap).toBe(Math.round(((best?.score ?? 0) - 19.6 - (best?.twoHand ? 9.4 : 0)) * 100) / 100);
    const two = twinkView(report([item("MAIN_HAND", ICICLE_ROD)]));
    for (const aim of ["score", "survival", "power"] as const) {
      const off = planTwink(two, { ...DEFAULT_CHOICE, aim, now: true }, 29).rows.find((r) => r.slot === 17);
      expect([off?.verdict, off?.gap, off?.words]).toEqual(["unknown", null, ONE_HAND_WORDS]);
    }
  });

  it("subtracts the off hand's stats under a stat aim, even with only the main hand's kind of slot shown (constructed rows)", () => {
    const tv = twinkView(report(PAIR));
    const main = tv.rows.find((r) => r.slot === 16);
    const off = tv.rows.find((r) => r.slot === 17);
    if (!main?.worn || !off?.worn) throw new Error("no rows");
    const staff = { ...(main.candidates[0] as NonNullable<typeof main.best>), twoHand: true, score: 30, amounts: { stamina: 10 } };
    const [mainWorn, offWorn] = [main.worn, off.worn];
    const rows = (offAmounts: Record<string, number>) => ({
      ...tv,
      rows: [
        { ...main, worn: { ...mainWorn, amounts: { stamina: 3 } }, candidates: [staff] },
        { ...off, worn: { ...offWorn, amounts: offAmounts }, candidates: [] },
      ],
    });
    const choice = { ...DEFAULT_CHOICE, aim: "survival" as const };
    expect(planTwink(rows({ stamina: 5 }), choice, 29).rows[0]?.gap).toBe(2);
    // The off hand's stats are not listed though it scores: the gain is unknown.
    const unknown = planTwink(rows({}), choice, 29).rows[0];
    expect([unknown?.verdict, unknown?.gap]).toEqual(["unknown", null]);
  });
});

describe("a worn trinket with no counted stat", () => {
  it("is never upgraded over, and the slot says the list counts stats only", () => {
    const s = slot([item("TRINKET_1", INSIGNIA)], 13);
    expect(s.worn?.score).toBe(0);
    expect(s.candidates[0]?.score).toBeGreaterThan(0);
    expect([s.verdict, s.gap, s.gap_words]).toEqual(["not_scored", null, EFFECT_WORDS]);
    const tv = twinkView(report([item("TRINKET_1", INSIGNIA)]));
    const row = planTwink(tv, { ...DEFAULT_CHOICE, aim: "survival" }, 29).rows.find((r) => r.slot === 13);
    expect([row?.verdict, row?.gap]).toEqual(["unknown", null]);
  });

  it("leaves an empty trinket slot a gain, and notes effects beside a worn trinket with stats", () => {
    expect(slot([], 13).verdict).toBe("better");
    expect(slot([item("TRINKET_1", 21568)], 13).gap_words.endsWith(EFFECTS_TOO)).toBe(true);
  });

  it("is said on the page as not compared, not as an unscored item", () => {
    const items = [item("TRINKET_1", INSIGNIA), item("MAIN_HAND", ICICLE_ROD)];
    const r = lookupReadiness(view(items), 29) as LookupReadinessReady;
    const html = renderToStaticMarkup(createElement(ReadinessBlock, { view: r.view }));
    expect(html).toContain("2 slots cannot be compared, so they are left out.");
    expect(html).toContain("Not compared");
    expect(html).not.toContain("worn items are not scored");
  });
});

describe("the worn item's stats", () => {
  it("come from the table", () => {
    const worn = slot([item("HEAD", GOGGLES)], 1).worn;
    expect(worn?.stats.map((s) => [s.name, s.amount])).toEqual([["spirit", 4], ["stamina", 4]]);
  });

  it("claim no stamina gain for the goggles over the same goggles", () => {
    const tv = twinkView(report([item("HEAD", GOGGLES)]));
    const only = { ...tv, rows: tv.rows.filter((r) => r.slot === 1).map((r) => ({ ...r, candidates: r.worn ? [{ ...r.worn, worn: true }] : [] })) };
    const row = planTwink(only, { ...DEFAULT_CHOICE, aim: "survival" }, 29).rows[0];
    expect([row?.verdict, row?.gap]).toEqual(["best", null]);
    // And with the site's whole list: the gain is over the goggles' 4, never over 0.
    const full = planTwink(tv, { ...DEFAULT_CHOICE, aim: "survival" }, 29).rows.find((r) => r.slot === 1);
    expect(full?.gap ?? 0).toBe(Math.max((full?.best?.amounts.stamina ?? 0) - 4, 0));
  });

  it("are unknown, never zero, when a scored item lists none", () => {
    const tv = twinkView(report([item("HEAD", GOGGLES)]));
    const bare = {
      ...tv,
      rows: tv.rows.filter((r) => r.slot === 1).map((r) => ({ ...r, worn: r.worn && { ...r.worn, amounts: {} }, candidates: r.candidates.filter((c) => c.itemId !== GOGGLES) })),
    };
    const row = planTwink(bare, { ...DEFAULT_CHOICE, aim: "survival" }, 29).rows[0];
    expect([row?.verdict, row?.gap]).toEqual(["unknown", null]);
  });

  it("add a suffix's own to the item's", () => {
    const worn = slot([{ ...item("OFF_HAND", 15972), bonusIds: [12718] }], 17).worn;
    expect(worn?.suffix?.stats.length).toBeGreaterThan(0);
    expect(worn?.stats).toEqual(worn?.suffix?.stats);
  });
});

describe("the other side's quests and vendors", () => {
  it("is said once where the site's lists are shown", () => {
    const readiness = lookupReadiness(view([item("HEAD", GOGGLES)]), 29);
    const html = renderToStaticMarkup(createElement(LookupReadinessView, { readiness, bracketHref: (b: number) => `?bracket=${b}` }));
    expect(html.split(OTHER_SIDE_NOTE)).toHaveLength(2);
  });

  it("is said once on the gear when another level's list comes from the site", () => {
    const tv = twinkView(report([]));
    const html = renderToStaticMarkup(
      createElement(BracketChoice, { view: tv, picked: 39, pick: () => undefined, onGear: true, character: null }),
    );
    expect(html.split(OTHER_SIDE_NOTE)).toHaveLength(2);
    const synced = renderToStaticMarkup(
      createElement(BracketChoice, { view: tv, picked: 29, pick: () => undefined, onGear: true, character: null }),
    );
    expect(synced).not.toContain(OTHER_SIDE_NOTE);
  });
});

describe("the total counts only what can be worn together", () => {
  const candidate = (twoHand: boolean, gain: number | null) => ({ twoHand, gain });
  const main = (gap: number, oneHand: number | null) => ({
    slot: 16,
    gap,
    best: { twoHand: true },
    candidates: [candidate(true, gap), candidate(false, oneHand)],
  });
  const off = (gap: number) => ({ slot: 17, gap, best: { twoHand: false }, candidates: [] });
  const head = { slot: 1, gap: 1, best: { twoHand: false }, candidates: [] };

  it("names no two-hander whose gain is not known as adding less (constructed)", () => {
    const row = (twoGain: number | null) =>
      ({ slot: 16, verdict: "upgrade", best: { twoHand: false, score: 12, gain: 11 }, candidates: [{ twoHand: true, score: 20, gain: twoGain }] }) as unknown as TwinkRow;
    const off = { slot: 17, verdict: "unknown", worn: {} } as unknown as TwinkRow;
    expect(keptOver(row(null), off)).toBeNull();
    expect(keptOver(row(10), off)?.score).toBe(20);
  });

  it("takes the one-hander with the off hand as it is where that adds the most (constructed)", () => {
    const two = { twoHand: true, gain: 10, itemId: 1 };
    const one = { twoHand: false, gain: 11, itemId: 2, limitCategory: 7 };
    const held = { twoHand: false, gain: 1, itemId: 3, limitCategory: 7 };
    const slots = [
      { slot: 16, gap: 10, best: two, candidates: [two, one] },
      { slot: 17, gap: 1, best: held, candidates: [held] },
    ];
    expect(handsOf(slots[0], slots[1])).toEqual({ dropOff: false, oneHand: 1, offHand: null });
    expect(upgradeTotals(slots)).toEqual({ upgrades: 1, totalGap: 11 });
  });

  it("takes the two-hander, or the one-hander with the off hand, whichever adds more (constructed)", () => {
    expect(upgradeTotals([head, main(20.7, 2.5), off(0.6)])).toEqual({ upgrades: 2, totalGap: 21.7 });
    expect(upgradeTotals([head, main(5, 4), off(3)])).toEqual({ upgrades: 3, totalGap: 8 });
    expect(upgradeTotals([head, main(2, null), off(3)])).toEqual({ upgrades: 2, totalGap: 4 });
    expect(upgradeTotals([main(5, -1), off(3)])).toEqual({ upgrades: 1, totalGap: 5 });
    expect(upgradeTotals([main(5, 4)])).toEqual({ upgrades: 1, totalGap: 5 });
    expect(upgradeTotals([off(3)])).toEqual({ upgrades: 1, totalGap: 3 });
  });

  it("is so on the readiness view, the gear and the planner, with the percentage unchanged", () => {
    const items = [item("MAIN_HAND", TOOTHPICK), item("OFF_HAND", ORB)];
    const r = report(items);
    const rv = readinessView(r);
    const gaps = rv.slots.filter((s) => s.verdict === "upgrade");
    const offGap = gaps.find((s) => s.slot === 17)?.gap;
    expect([gaps.find((s) => s.slot === 16)?.gap, offGap]).toEqual([20.7, 0.6]);
    const sum = gaps.reduce((n, s) => n + (s.gap ?? 0), 0);
    expect(rv.totalGap).toBe(Math.round((sum - 0.6) * 100) / 100);
    expect(rv.upgrades).toBe(gaps.length - 1);
    expect(rv.percent).toBe(readinessPercent(rv.slots));
    const tv = twinkView(r);
    expect([tv.upgrades, tv.totalGap]).toEqual([rv.upgrades, rv.totalGap]);
    const planned = planTwink(tv, { ...DEFAULT_CHOICE, now: true, slots: "weapons" }, 29);
    const rows = planned.rows.filter((x) => x.verdict === "upgrade");
    expect(planned.upgrades).toBe(rows.length - 1);
    expect(planned.totalGap).toBe(Math.round((rows.reduce((n, x) => n + (x.gap ?? 0), 0) - 0.6) * 100) / 100);
  });
});

describe("a synced report whose words are not today's", () => {
  /** The report with every slot's sentence replaced, and each of `v080`'s slots as an older app had it (constructed). */
  function reworded(items: LookupItem[], v080: number[] = []) {
    const r = report(items);
    for (const s of r.twink.slots) {
      s.gap_words = "an older sentence";
      if (!v080.includes(s.slot)) continue;
      for (const c of s.candidates) c.score_gain = c.score - (s.worn?.score ?? 0);
      s.gap = s.candidates[0]?.score_gain ?? null;
      s.verdict = "better";
    }
    return r;
  }

  it("still calls no trinket an upgrade over one with no counted stat", () => {
    const r = reworded([item("TRINKET_1", INSIGNIA)], [13]);
    const tv = twinkView(r);
    for (const choice of [DEFAULT_CHOICE, { ...DEFAULT_CHOICE, aim: "survival" as const }]) {
      const row = planTwink(tv, choice, 29).rows.find((x) => x.slot === 13);
      expect([row?.verdict, row?.gap, row?.words]).toEqual(["unknown", null, EFFECT_WORDS]);
    }
    const s = readinessView(r).slots.find((x) => x.slot === 13);
    expect([s?.verdict, s?.gap, s?.words]).toEqual(["unknown", null, EFFECT_WORDS]);
  });

  it("still sees an off hand with no gains as needing a one-handed weapon", () => {
    const row = twinkView(reworded([item("MAIN_HAND", ICICLE_ROD)])).rows.find((x) => x.slot === 17);
    expect([row?.blocked, row?.words]).toEqual([true, ONE_HAND_WORDS]);
  });

  it("does not guess from an older report that gives that off hand a gain", () => {
    const row = twinkView(reworded([item("MAIN_HAND", ICICLE_ROD)], [17])).rows.find((x) => x.slot === 17);
    expect([row?.blocked, row?.verdict]).toEqual([false, "upgrade"]);
  });
});

describe("the projection after the next steps", () => {
  const listed = (score: number, twoHand = false) => ({ score, twoHand, kinds: [], binds: true }) as unknown as ReadinessItem;
  function row(slot: number, verdict: ReadinessSlot["verdict"], gap: number | null, best: ReadinessItem | null, worn: ReadinessItem | null = null) {
    return { slot, slotName: String(slot), verdict, gap, best, worn, gate: null, from: null, words: null, unscored: null } as ReadinessSlot;
  }
  const after = (slots: ReadinessSlot[]) => {
    const v = { level: 29, slots } as ReadinessView;
    return percentAfter(v, nextSteps(v));
  };

  it("leaves the off hand out once a two-hander is taken (constructed: empty hands, 40 and 10)", () => {
    const slots = [row(16, "upgrade", 40, listed(40, true)), row(17, "upgrade", 10, listed(10))];
    expect(readinessPercent(slots)).toBe(0);
    expect(after(slots)).toBe(100);
  });

  it("stops counting a worn off hand, its score and its gap (constructed)", () => {
    // Head: 5 of 10. Off hand: a worn 8 at its best, which the two-hander puts away.
    const slots = [
      row(16, "upgrade", 12, listed(40, true), listed(20)),
      row(17, "best", 0, listed(8), listed(8)),
      row(1, "unknown", null, listed(10), null),
      row(2, "upgrade", 5, listed(10), listed(5)),
    ];
    const v = { level: 29, slots } as ReadinessView;
    const steps = nextSteps(v).filter((s) => s.slot === 16);
    // 45 of 50 with the off hand left out; 53 of 58 if it still counted.
    expect(percentAfter(v, steps)).toBe(90);
  });

  it("compares the off hand again when a one-hander replaces a worn two-hander (constructed)", () => {
    const blocked = { ...row(17, "unknown", null, listed(10)), words: ONE_HAND_WORDS };
    const slots = [row(16, "upgrade", 10, listed(30), listed(20, true)), blocked];
    // 30 of 40: the freed off hand is empty.
    expect(after(slots)).toBe(75);
    // A best off hand with no score is left out, not guessed.
    expect(after([slots[0] as ReadinessSlot, { ...blocked, best: null }])).toBe(100);
    // Another two-hander keeps it blocked.
    expect(after([row(16, "upgrade", 10, listed(30, true), listed(20, true)), blocked])).toBe(100);
    // With no weapon among the steps nothing changes.
    expect(percentAfter({ level: 29, slots } as ReadinessView, [])).toBe(readinessPercent(slots));
  });

  it("is so on a looked-up character wearing a two-hander (constructed)", () => {
    const now = readinessView(report([item("MAIN_HAND", ICICLE_ROD)]));
    const step = nextSteps(now).find((s) => s.slot === 16);
    expect(step?.item.twoHand).toBe(true);
    const then = readinessView(report([item("MAIN_HAND", step?.item.itemId as number)]));
    expect(percentAfter(now, step ? [step] : [])).toBe(then.percent);
  });
});

/** A slot of a constructed report, and its first listed item. */
function slotOf(r: ReturnType<typeof report>, n: number) {
  const s = r.twink.slots.find((x) => x.slot === n);
  if (!s) throw new Error(`no slot ${n}`);
  return s;
}
function firstOf(s: ReturnType<typeof slotOf>) {
  const c = s.candidates[0];
  if (!c) throw new Error(`nothing listed for slot ${s.slot}`);
  return c;
}

describe("one side of the hands (M31-09)", () => {
  it("names a pair that can be worn together, in the steps, rows and total (constructed)", () => {
    const r = report([]);
    const main = slotOf(r, 16);
    const off = slotOf(r, 17);
    const first = firstOf(main);
    const one = { ...first, two_hand: false, limit_category: 0, unique: false };
    const staff = { ...first, item_id: 1, name: "A Staff", two_hand: true, score: 17, score_gain: 17 };
    const sword = { ...one, item_id: 2, name: "A Sword", score: 10, score_gain: 10, limit_category: 7 };
    const knife = { ...one, item_id: 4, name: "A Knife", score: 5, score_gain: 5 };
    const orb = { ...firstOf(off), item_id: 3, name: "An Orb", suffix: null, score: 12, score_gain: 12, limit_category: 7 };
    const tome = { ...orb, item_id: 5, name: "A Tome", score: 11, score_gain: 11, limit_category: 0 };
    Object.assign(main, { candidates: [staff, sword, knife], gap: 17, verdict: "better" });
    Object.assign(off, { candidates: [orb, tome], gap: 12, verdict: "better" });
    r.twink.slots = [main, off];
    const v = readinessView(r);
    expect(nextSteps(v).map((s) => [s.item.name, s.gain])).toEqual([["A Sword", 10], ["A Tome", 11]]);
    const rows = v.slots.map((s) => shownSlot(v, s));
    expect(rows.map((x) => [x.slot.best?.name, x.slot.gap])).toEqual([["A Sword", 10], ["A Tome", 11]]);
    expect(rows[1]?.note).toBe(offPairWords("An Orb", "A Sword", "A Tome"));
    expect([v.totalGap, percentAfter(v, nextSteps(v))]).toEqual([21, 100]);
    expect(handsRows(twinkView(r).rows).map((x) => [x.best?.name, x.gap])).toEqual([["A Sword", 10], ["A Tome", 11]]);
  });

  it("keeps the best one-hander behind a list of two-handers only where the pair adds more (constructed)", () => {
    const r = report([]);
    const main = slotOf(r, 16);
    const off = slotOf(r, 17);
    const first = firstOf(main);
    const staff = { ...first, item_id: 1, name: "A Staff", two_hand: true, score: 20, score_gain: 20 };
    const sword = { ...first, item_id: 2, name: "A Sword", two_hand: false, score: 15, score_gain: 15 };
    const orb = { ...firstOf(off), item_id: 3, name: "An Orb", suffix: null, score: 10, score_gain: 10 };
    Object.assign(main, { candidates: [staff, sword], gap: 20, verdict: "better" });
    Object.assign(off, { candidates: [orb], gap: 10, verdict: "better" });
    const names = (slots: TwinkSlot[]) => sharePairs(slots, null, 1)[0]?.candidates.map((c) => c.name);
    expect(names([main, off])).toEqual(["A Staff", "A Sword"]);
    // 15 + 10 is no more than 25.
    const big = { ...main, candidates: [{ ...staff, score: 25, score_gain: 25 }, sword], gap: 25 };
    expect(names([big, off])).toEqual(["A Staff"]);
  });

  it("shows rows whose gaps add up to the total, and names the chosen one-hander (constructed)", () => {
    const r = report([]);
    const main = slotOf(r, 16);
    const off = slotOf(r, 17);
    const first = firstOf(main);
    const staff = { ...first, item_id: 1, name: "A Staff", two_hand: true, score: 20, score_gain: 20 };
    const sword = { ...first, item_id: 2, name: "A Sword", two_hand: false, score: 15, score_gain: 15 };
    const orb = { ...firstOf(off), item_id: 3, name: "An Orb", suffix: null, score: 10, score_gain: 10 };
    Object.assign(main, { candidates: [staff, sword], gap: 20, verdict: "better" });
    Object.assign(off, { candidates: [orb], gap: 10, verdict: "better" });
    r.twink.slots = [main, off];
    const v = readinessView(r);
    const rows = v.slots.map((s) => shownSlot(v, s));
    expect(rows.map((x) => [x.slot.best?.name, x.slot.gap])).toEqual([["A Sword", 15], ["An Orb", 10]]);
    expect(rows[0]?.note).toBe(pairWords("A Staff", "A Sword"));
    expect(rows.reduce((n, x) => n + (x.slot.gap ?? 0), 0)).toBe(v.totalGap);
    const planned = handsRows(twinkView(r).rows);
    expect(planned.map((x) => [x.best?.name, x.gap])).toEqual([["A Sword", 15], ["An Orb", 10]]);

    // The two-hander wins: the off hand shows no gap and says why.
    Object.assign(main, { candidates: [{ ...staff, score: 40, score_gain: 40 }, sword], gap: 40 });
    const w = readinessView(r);
    const other = w.slots.map((s) => shownSlot(w, s));
    expect(other.map((x) => [x.slot.gap, x.note])).toEqual([[40, null], [null, OFF_LEFT_WORDS]]);
    expect(w.totalGap).toBe(40);
  });

  const stepGains = (v: ReadinessView) => Math.round(nextSteps(v).reduce((n, s) => n + s.gain, 0) * 100) / 100;

  it("tells empty hands to get a weapon first, and the steps add up to the total", () => {
    const v = readinessView(report([]));
    const steps = nextSteps(v);
    expect(steps[0]?.slot).toBe(16);
    expect(stepGains(v)).toBe(v.totalGap);
  });

  it("adds up with an empty main hand and a worn off hand, and with a two-hander worn", () => {
    for (const items of [[item("OFF_HAND", ORB)], [item("MAIN_HAND", ICICLE_ROD)]]) {
      const v = readinessView(report(items));
      expect(stepGains(v)).toBe(v.totalGap);
    }
    expect(nextSteps(readinessView(report([item("MAIN_HAND", ICICLE_ROD)]))).map((s) => s.slot)).not.toContain(17);
  });

  it("names the one-hander beside the off hand where the pair adds more (constructed)", () => {
    const r = report([]);
    const main = slotOf(r, 16);
    const off = slotOf(r, 17);
    const first = firstOf(main);
    const staff = { ...first, item_id: 1, name: "A Staff", two_hand: true, score: 20, score_gain: 20 };
    const sword = { ...first, item_id: 2, name: "A Sword", two_hand: false, score: 15, score_gain: 15 };
    const orb = { ...firstOf(off), item_id: 3, name: "An Orb", suffix: null, score: 10, score_gain: 10 };
    Object.assign(main, { candidates: [staff, sword], gap: 20, verdict: "better" });
    Object.assign(off, { candidates: [orb], gap: 10, verdict: "better" });
    r.twink.slots = [main, off];
    const v = readinessView(r);
    expect(nextSteps(v).map((s) => [s.slot, s.item.name, s.gain])).toEqual([
      [16, "A Sword", 15],
      [17, "An Orb", 10],
    ]);
    expect([v.totalGap, v.upgrades, percentAfter(v, nextSteps(v))]).toEqual([25, 2, 100]);
  });
});

describe("one of a kind (M31-10)", () => {
  /** A lookup with nothing worn, its two finger lists replaced (constructed). */
  function fingers(extra: Record<string, unknown>) {
    const r = report([]);
    const slots = [11, 12].map((n) => slotOf(r, n));
    for (const s of slots) {
      const c = firstOf(s);
      Object.assign(s, { candidates: [{ ...c, item_id: 1, name: "A Ring", suffix: null, score: 10, score_gain: 10, ...extra }], gap: 10, verdict: "better" });
    }
    r.twink.slots = slots;
    return r;
  }

  it("says two of a ring that is not unique, once", () => {
    const v = readinessView(fingers({ unique: false, limit_category: 0 }));
    expect(nextSteps(v).map((s) => [s.slot, s.also?.slot, s.gain])).toEqual([[11, 12, 20]]);
    expect(percentAfter(v, nextSteps(v))).toBe(100);
    const html = renderToStaticMarkup(createElement(NextSteps, { view: v }));
    expect(html).toContain("two of ");
    expect(html.match(/A Ring/g)).toHaveLength(1);
  });

  it("does not promise two where an older app's report does not say whether it may (constructed)", () => {
    const r = fingers({ unique: undefined, limit_category: undefined });
    const html = renderToStaticMarkup(createElement(NextSteps, { view: readinessView(r) }));
    expect(html).toContain("if the game lets you wear two");
    const known = renderToStaticMarkup(createElement(NextSteps, { view: readinessView(fingers({ unique: false, limit_category: 0 })) }));
    expect(known).not.toContain("if the game lets you wear two");
  });

  it("never pairs two of a one-of-a-kind item across the hands, in a step or a row", () => {
    // Every class and race with lists, every bracket, the newest build, empty hands.
    let compared = 0;
    for (const classId of [1, 2, 3, 4, 5, 7, 8, 9, 11]) {
      for (const level of [19, 29, 39, 49, 59]) {
        for (const raceId of [1, 2, 3, 4, 5, 6, 7, 8]) {
          const r = lookupReadiness({ ...view([]), classId, raceId }, level);
          if (r.status !== "ready") continue;
          const steps = nextSteps(r.view);
          const [main, off] = [16, 17].map((n) => steps.find((s) => s.slot === n));
          const rows = [16, 17].map((n) => r.view.slots.find((s) => s.slot === n)).map((s) => s && shownSlot(r.view, s).slot);
          const where = `${classId} ${raceId} ${level}`;
          const two = steps.find((s) => s.also && [16, 17].includes(s.slot));
          if (two) expect(Boolean(two.item.unique || two.item.limitCategory), where).toBe(false);
          if (main && off) {
            compared += 1;
            expect(conflicts(main.item, off.item), where).toBe(false);
          }
          const [a, b] = rows;
          if (a?.best && b?.best && a.gap !== null && b.gap !== null) expect(conflicts(a.best, b.best), where).toBe(false);
        }
      }
    }
    expect(compared).toBeGreaterThan(20);
  });

  it("never lists one unique ring of the site's tables for both fingers", () => {
    // Every class and race with lists, every level, the newest build.
    let compared = 0;
    for (const classId of [1, 2, 3, 4, 5, 7, 8, 9, 11]) {
      for (const level of [19, 29, 39, 49, 59]) {
        const r = [1, 2, 3, 4, 5, 6, 7, 8]
          .map((raceId) => lookupReadiness({ ...view([]), classId, raceId }, level))
          .find((x) => x.status === "ready") as LookupReadinessReady;
        for (const [a, b] of [[11, 12], [13, 14]]) {
          const [x, y] = [a, b].map((n) => r.view.slots.find((s) => s.slot === n)?.best);
          if (!x || !y) continue;
          compared += 1;
          expect(conflicts(x, y), `${classId} ${level} ${a}`).toBe(false);
        }
      }
    }
    expect(compared).toBeGreaterThan(40);
  });
});

describe("steps a player can act on (M31-14)", () => {
  const OLD = "Not known: the QuestieDB addon lists no quest, drop or vendor for it";

  it("rewords an older app's sentence without an addon's name", () => {
    expect(sourceWords(OLD, false)).toBe(AUCTION_WORDS);
    expect(sourceWords(OLD, true)).toBe(UNKNOWN_WORDS);
    expect(sourceWords("Not known: the QuestieDB addon does not list this item", undefined)).toBe(UNKNOWN_WORDS);
    // Nothing was looked at: no claim about vendors.
    expect(sourceWords("Not known: this game folder has no QuestieDB addon", false)).toBe(UNKNOWN_WORDS);
    expect(sourceWords("Sold by A Seller", false)).toBe("Sold by A Seller");
    expect(sourceWords(null, false)).toBeNull();
  });

  /** A synced report with sources read: head bound and unknown, neck traded and unknown, chest a known drop (constructed). */
  function sourced() {
    const r = report([]);
    r.twink.sources_read = true;
    r.twink.sources_absent = null;
    const slots = [1, 2, 5].map((n) => slotOf(r, n));
    const gains: Record<number, number> = { 1: 30, 2: 20, 5: 5 };
    for (const s of slots) {
      const c = firstOf(s);
      const drop = s.slot === 5;
      const one = {
        ...c,
        score: gains[s.slot],
        score_gain: gains[s.slot],
        required_level: 1,
        binds_on_pickup: s.slot !== 2,
        source: drop ? "Drops from A Thug" : OLD,
        sources: drop ? [{ kind: "drop" as const, id: 1, name: "A Thug", level: null, zone: null, chance: null }] : [],
      };
      Object.assign(s, { candidates: [one], gap: gains[s.slot], verdict: "better" });
    }
    r.twink.slots = slots;
    return r;
  }

  it("puts what can be bought or found before a bigger gain that cannot, and says each plainly", () => {
    const v = readinessView(sourced());
    expect(nextSteps(v).map((s) => [s.slot, s.gain, s.obtainable])).toEqual([
      [2, 20, true],
      [5, 5, true],
      [1, 30, false],
    ]);
    const html = renderToStaticMarkup(createElement(NextSteps, { view: v }));
    expect(html).not.toContain("QuestieDB");
    expect(html).not.toContain("From: No ");
    expect(html).toContain(`${AUCTION_WORDS}.`);
    expect(html).toContain(`${UNKNOWN_WORDS}.`);
    expect(html).toContain("From: Drops from A Thug.");
    expect(html).not.toContain("Can be traded or sold to you.");
  });
});
