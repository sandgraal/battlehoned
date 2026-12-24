import { describe, expect, it } from "vitest";

import twinkRow from "../../fixtures/character/level-30/char-twink.json";
import sourcedRow from "../../fixtures/character/sourced/char-twink.json";
import m11TwinkRow from "../../fixtures/reports/char-twink.json";
import { twinkView } from "@/lib/character";
import { gateOf, questGates, readinessPercent, readinessView, type ReadinessSlot } from "@/lib/readiness";
import { readReport, type CharTwinkReport } from "@/lib/reports";

// level-30 and reports/ are real `char twink --json` output on the captured
// install; sourced/ is the level-30 row with three constructed item sources
// (fixtures/character/README.md).

function body(row: { body: unknown }): CharTwinkReport {
  const b = readReport("char twink", row.body);
  if (b === null) throw new Error("fixture is not a char twink body");
  return b;
}

function slot(view: { slots: ReadinessSlot[] }, n: number): ReadinessSlot {
  const s = view.slots.find((x) => x.slot === n);
  if (!s) throw new Error(`no slot ${n}`);
  return s;
}

describe("readinessView on the level 30 report", () => {
  const view = readinessView(body(twinkRow));

  it("reads the bracket, the weights and the planner", () => {
    expect(view.bracket).toBe(39);
    expect(view.level).toBe(30);
    expect(view.weights).toBe("affliction");
    expect(view.planner).toBe("https://forevertwinking.com/planner?class=warlock&race=undead&bracket=l39");
    expect(view.tablesBuild).toBe("1.60.1.71542");
    expect(view.savedAt).toMatch(/^2026-/);
  });

  it("keeps every slot twinkView keeps, with the report's verdicts", () => {
    expect(view.slots.map((s) => s.slot)).toEqual(twinkView(body(twinkRow)).rows.map((r) => r.slot));
    // Legs: Filigreed Shadow Leggings (18) against Shadoweave Pants (25.8).
    const legs = slot(view, 7);
    expect(legs.verdict).toBe("upgrade");
    expect(legs.gap).toBe(7.8);
    expect(legs.worn?.name).toBe("Filigreed Shadow Leggings");
    expect(legs.best?.name).toBe("Shadoweave Pants");
    expect(legs.best?.score).toBe(25.8);
    // Head: a random-suffix green with no item row, scored from its suffix.
    const head = slot(view, 1);
    expect(head.worn?.score).toBe(17);
    expect(head.unscored).toBeNull();
    expect(head.fromSuffix).toBe(true);
    expect(legs.fromSuffix).toBe(false);
    // Waist: no suffix and no item row, so it stays unscored, and says why.
    const waist = slot(view, 6);
    expect(waist.verdict).toBe("unknown");
    expect(waist.gap).toBeNull();
    expect(waist.unscored).toBe("the public game data has no stats for this item");
    // Off hand: empty behind a two-handed staff, so it is not a gain.
    const off = slot(view, 17);
    expect(off.worn).toBeNull();
    expect(off.verdict).toBe("unknown");
    expect(off.gap).toBeNull();
  });

  it("counts the slots: 12 upgrades, 5 not compared, none at their best", () => {
    expect(view.upgrades).toBe(12);
    expect(view.unknown).toBe(5);
    expect(view.atBest).toBe(0);
    expect(view.scored).toBe(12);
    expect(view.totalGap).toBe(103.35);
  });

  it("works out the percentage from the report's own gaps and scores", () => {
    // Best scores of the twelve compared slots, and their gaps, from the fixture.
    const best = 23.6 + 18.6 + 12.6 + 22.05 + 25.8 + 21.2 + 11.8 + 24 + 16 + 6.4 + 13.15 + 66.5;
    const gap = 6.6 + 11.6 + 1.6 + 9.05 + 7.8 + 9.4 + 5.6 + 14.25 + 8.8 + 3.2 + 4.15 + 21.3;
    expect(view.percent).toBe(Math.floor(100 * (1 - gap / best)));
    expect(view.percent).toBe(60);
  });

  it("gives each item a Wowhead address on Wowhead's origin", () => {
    const legs = slot(view, 7);
    expect(legs.best?.wowheadUrl).toBe(`https://www.wowhead.com/forever/item=${legs.best?.itemId}`);
    expect(legs.worn?.wowheadUrl).toMatch(/^https:\/\/www\.wowhead\.com\/forever\/item=\d+$/);
  });

  it("names the level gate, and says once that sources were not read", () => {
    expect(slot(view, 8).gate?.level).toBe(30); // Black Slippers, requires level 30
    expect(slot(view, 17).gate?.level).toBeNull(); // no required level
    expect(view.sourcesAbsent).toBe("this game folder has no QuestieDB addon");
    expect(view.slots.every((s) => s.from === null)).toBe(true);
  });
});

describe("readinessView with sources (constructed)", () => {
  const view = readinessView(body(sourcedRow));

  it("counts the above-cap worn wrist as nothing", () => {
    const wrist = slot(view, 9);
    expect(wrist.worn?.aboveCap).toBe(true);
    expect(wrist.worn?.score).toBe(30);
    expect(wrist.verdict).toBe("upgrade");
    expect(wrist.gap).toBe(6.6);
    expect(readinessPercent([wrist])).toBe(0);
    expect(slot(view, 7).worn?.aboveCap).toBe(false);
  });

  it("names quest gates and where each best item comes from", () => {
    expect(view.sourcesAbsent).toBeNull();
    const feet = slot(view, 8);
    expect(feet.gate?.quests).toEqual([{ name: "A Constructed Errand", level: 30 }]);
    expect(feet.from).toContain("A reward of the quest A Constructed Errand");
    const off = slot(view, 17);
    expect(off.gate?.quests).toEqual([{ name: "A Constructed Lesson", level: null }]);
    const legs = slot(view, 7);
    expect(legs.gate?.quests).toEqual([]);
    expect(legs.from).toBe("Drops from Constructed Cultist (1.5%, Constructed Hollow)");
  });
});

describe("readinessView on M26-11's report (level 13, 19 bracket)", () => {
  const view = readinessView(body(m11TwinkRow));

  it("counts empty slots as upgrades and no-candidate slots apart", () => {
    expect(view.bracket).toBe(19);
    expect(view.none).toBe(2);
    expect(slot(view, 13).best).toBeNull();
    expect(slot(view, 13).gate).toBeNull();
    expect(slot(view, 1).worn).toBeNull();
    expect(slot(view, 1).verdict).toBe("upgrade");
    expect(view.percent).not.toBeNull();
  });
});

describe("readinessPercent", () => {
  const item = (score: number | null, aboveCap = false) => ({ score, aboveCap }) as unknown as ReadinessSlot["best"];

  it("counts a worn item above the bracket's cap as nothing: 0% for that slot", () => {
    // The report gives such a slot the best's whole score as its gap.
    expect(readinessPercent([{ verdict: "upgrade", gap: 10, best: item(10), worn: item(30, true) }])).toBe(0);
    // Alongside a slot at its best, it halves the total.
    expect(
      readinessPercent([
        { verdict: "upgrade", gap: 10, best: item(10), worn: item(30, true) },
        { verdict: "best", gap: 0, best: item(10), worn: item(10) },
      ]),
    ).toBe(50);
  });

  it("takes an upgrade slot's top from the best item, not a higher worn score", () => {
    expect(readinessPercent([{ verdict: "upgrade", gap: 4, best: item(10), worn: item(12) }])).toBe(60);
  });

  it("is 100 when every compared slot is at its best", () => {
    expect(
      readinessPercent([
        { verdict: "best", gap: 0, best: item(10), worn: item(10) },
        { verdict: "unknown", gap: null, best: item(5), worn: item(null) },
      ]),
    ).toBe(100);
  });

  it("is 0 when every slot is empty", () => {
    expect(readinessPercent([{ verdict: "upgrade", gap: 4, best: item(4), worn: null }])).toBe(0);
  });

  it("rounds down, so it never claims a slot that is not there", () => {
    expect(readinessPercent([{ verdict: "upgrade", gap: 0.01, best: item(100), worn: item(99.99) }])).toBe(99);
  });

  it("is null when nothing can be compared", () => {
    expect(readinessPercent([])).toBeNull();
    expect(readinessPercent([{ verdict: "unknown", gap: null, best: item(3), worn: item(null) }])).toBeNull();
    expect(readinessPercent([{ verdict: "none", gap: null, best: null, worn: null }])).toBeNull();
  });
});

describe("gates", () => {
  it("reads quests and quest hand-overs only", () => {
    expect(
      questGates([
        { kind: "quest", id: 1, name: "Q", level: 5 },
        { kind: "quest_item", id: 2, name: null, level: null },
        { kind: "drop", id: 3, name: "N", level: 9 },
      ]),
    ).toEqual([
      { name: "Q", level: 5 },
      { name: "Quest 2", level: null },
    ]);
  });

  it("shows a hostile quest name as visible codes", () => {
    expect(questGates([{ kind: "quest", id: 1, name: "a\u202eb", level: 1 }])[0]?.name).toBe("a⟨U+202E⟩b");
  });

  it("asks no level for a required level of 0 or 1", () => {
    expect(gateOf({ required_level: 1 }).level).toBeNull();
    expect(gateOf({ required_level: 0 }).level).toBeNull();
    expect(gateOf({ required_level: 25, binds_on_pickup: true })).toEqual({ level: 25, quests: [], bindsOnPickup: true });
  });

  it("refuses a report address that is not Wowhead's and builds one from the id instead", () => {
    const b = body(twinkRow) as unknown as { twink: { slots: { slot: number; candidates: { wowhead: string }[] }[] } };
    const copy = structuredClone(b);
    const legs = copy.twink.slots.find((s) => s.slot === 7);
    if (!legs?.candidates[0]) throw new Error("no legs");
    legs.candidates[0].wowhead = "https://evil.example/forever/item=1";
    const view = readinessView(copy as unknown as CharTwinkReport);
    expect(slot(view, 7).best?.wowheadUrl).toMatch(/^https:\/\/www\.wowhead\.com\/forever\/item=\d+$/);
  });
});

describe("a gear section the lab-addon kept (M25-73)", () => {
  const KEPT_NS = 1797789600 * 1e9;

  it("dates the gear by its own time, and says nothing for an older report", () => {
    const old = readinessView(body(twinkRow)); // no gear_kept field at all
    expect(old.keptAt).toBeNull();
    expect(old.savedAt).not.toBeNull();
    const none = readinessView({ ...body(m11TwinkRow), gear_kept: null, gear_gathered_at_ns: null });
    expect(none.keptAt).toBeNull();
    const kept = readinessView({ ...body(m11TwinkRow), gear_kept: true, gear_gathered_at_ns: KEPT_NS });
    expect(kept.keptAt).toBe("2026-12-20T18:00:00.000Z");
    expect(kept.savedAt).toBe(none.savedAt);
  });

  it("reads a time no date holds as no date", () => {
    const view = readinessView({ ...body(m11TwinkRow), gear_kept: true, gear_gathered_at_ns: 1e13 * 1e9 });
    expect(view.keptAt).toBeNull();
    expect(view.savedAt).not.toBeNull();
  });
});
