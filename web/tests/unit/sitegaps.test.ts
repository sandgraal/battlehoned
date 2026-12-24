import { describe, expect, it } from "vitest";

import { boundNotCast, logCasts, type Learned } from "../../src/lib/advice";
import type { TwinkCandidate, TwinkView } from "../../src/lib/character";
import { answers, keyCost } from "../../src/lib/keyspells";
import { killerGroups } from "../../src/lib/killers";
import type { BindsCoachReport } from "../../src/lib/reports";
import { gearChanges, talentChanges } from "../../src/lib/simcsets";
import { goalLines } from "../../src/lib/talentadvice";
import { DEFAULT_CHOICE, planTwink, sourcesOf } from "../../src/lib/twinkplan";
import type { Tree } from "../../src/lib/talentplan";

// Constructed rows: the shapes these functions read, nothing else.
const spell = (name: string, keys: string[] = [], extra: Partial<Learned> = {}): Learned => ({
  slot: 1,
  name,
  rank: null,
  rankWord: null,
  passive: false,
  keys,
  macroKeys: [],
  macros: [],
  actionSlots: [],
  ...extra,
});

const coach = (warning: string | null) =>
  ({
    log: { warning, counts: { mine: 3, spells: [{ spell_name: "Kick", casts: 3 }] } },
    costs: { table: { high_cost: 4, unlisted: 5, keys: { "1": 1, F5: 4 }, modifiers: { SHIFT: 1, CTRL: 2 } } },
  }) as unknown as BindsCoachReport;

describe("spells and keys", () => {
  it("lists bound spells the newest log never shows, and nothing from another character's log", () => {
    const spells = [spell("Kick", ["1"]), spell("Sprint", ["2"]), spell("Stealth")];
    expect(boundNotCast(spells, logCasts(coach(null)) as Map<string, number>)).toEqual(["Sprint"]);
    expect(logCasts(coach("another character"))).toBeNull();
  });

  it("flags an unbound or hard interrupt and defensive", () => {
    const got = answers([spell("Kick", ["CTRL-F5"]), spell("Evasion"), spell("Sprint", ["1"])], coach(null));
    expect(got.map((a) => [a.name, a.state])).toEqual([["Evasion", "unbound"], ["Kick", "hard"], ["Sprint", "ok"]]);
    expect(keyCost(coach(null), "LSHIFT-1")?.cost).toBe(2);
  });

  it("groups deaths by kind of enemy", () => {
    const matches = [{ match_id: "m", status: "final" }] as never;
    const got = killerGroups(matches, {
      m: [
        { at_s: 10, killer: "a", class: "MAGE", spell: "Frostbolt" },
        { at_s: 30, killer: "b", class: null, spell: null },
        { at_s: 20, killer: "a", class: "MAGE", spell: "Frostbolt" },
      ],
    });
    expect(got.map((g) => [g.label, g.deaths])).toEqual([["Mage", 2], ["Creatures and others", 1]]);
    expect(got[0]?.abilities).toEqual([{ name: "Frostbolt", count: 2 }]);
  });
});

const item = (itemId: number, score: number, extra: Partial<TwinkCandidate> = {}): TwinkCandidate => ({
  itemId,
  name: `Item ${itemId}`,
  quality: "rare",
  itemLevel: 20,
  requiredLevel: 19,
  score,
  stats: "",
  icon: null,
  wowhead: null,
  source: null,
  worn: false,
  amounts: {},
  kinds: [],
  binds: true,
  suffixId: null,
  twoHand: false,
  ...extra,
});

const view: TwinkView = {
  bracket: 19,
  brackets: [19],
  weights: null,
  planner: null,
  words: null,
  upgrades: 1,
  totalGap: 5,
  notes: [],
  rows: [
    {
      slot: 16,
      slotName: "Main hand",
      worn: item(1, 5, { amounts: { stamina: 1 }, worn: true }),
      best: item(2, 10, { amounts: { stamina: 0 }, twoHand: true, suffixId: 7 }),
      gap: 5,
      verdict: "upgrade",
      words: null,
      candidates: [
        item(2, 10, { amounts: { stamina: 0 }, twoHand: true, suffixId: 7 }),
        item(3, 6, { amounts: { stamina: 9 }, binds: false, requiredLevel: 30 }),
      ],
    },
  ],
};

describe("twink choices", () => {
  it("keeps the report's answer by default and re-ranks for another aim or source", () => {
    expect(planTwink(view, DEFAULT_CHOICE, 19).rows[0]?.gap).toBe(5);
    const stamina = planTwink(view, { ...DEFAULT_CHOICE, aim: "survival" }, 19);
    expect([stamina.rows[0]?.best?.itemId, stamina.rows[0]?.gap]).toEqual([3, 8]);
    expect(planTwink(view, { ...DEFAULT_CHOICE, source: "trade" }, 19).rows[0]?.best?.itemId).toBe(3);
    expect(planTwink(view, { ...DEFAULT_CHOICE, source: "trade", now: true }, 19).rows[0]?.verdict).toBe("unknown");
    expect(planTwink(view, { ...DEFAULT_CHOICE, slots: "armour" }, 19).rows).toHaveLength(0);
    expect(sourcesOf(view).map((s) => s.id)).toEqual(["any", "trade"]);
  });
});

describe("table-backed worn items and macro keys", () => {
  it("shows no stat gain for the same item, and an unknown one when its stats are not listed", () => {
    const same = item(2, 10, { amounts: { stamina: 4 } });
    const bare = { ...same, amounts: {}, worn: true };
    const row = { ...(view.rows[0] as TwinkView["rows"][number]), worn: bare, best: same, candidates: [same] };
    const aimed = planTwink({ ...view, rows: [row] }, { ...DEFAULT_CHOICE, aim: "survival" }, 19).rows[0];
    expect(aimed?.verdict).toBe("best");
    const other = planTwink({ ...view, rows: [{ ...row, worn: { ...bare, itemId: 99 } }] }, { ...DEFAULT_CHOICE, aim: "survival" }, 19).rows[0];
    expect(other?.verdict).toBe("unknown");
  });

  it("counts a key on a macro for reach", () => {
    const got = answers([spell("Kick", [], { macroKeys: ["1"] }), spell("Evasion", [], { macroKeys: ["CTRL-F5"] })], coach(null));
    expect(got.map((a) => [a.name, a.state])).toEqual([["Evasion", "hard"], ["Kick", "ok"]]);
  });
});

const tree: Tree = {
  id: 1,
  build: "b",
  cap: 10,
  groups: [],
  nodes: new Map([[5, { id: 5, name: "Sprint", row: 1, col: 1, requires: [], entries: [{ id: 50, name: "Sprint", maxRanks: 2 }] }]]),
};

describe("SimulationCraft changes", () => {
  it("writes one profileset for each upgrade and saved plan", () => {
    expect(gearChanges(view)[0]?.lines).toEqual([
      'profileset."main_hand Item 2 g1"+=main_hand=,id=2,bonus_id=7',
      'profileset."main_hand Item 2 g1"+=off_hand=',
    ]);
    const plans = [{ name: "pvp", tree: 1, build: "b", picks: { 5: { rank: 2, entry: null } } }];
    expect(talentChanges(tree, plans)[0]?.lines).toEqual(['profileset."talents pvp t1"+=class_talents=50:2']);
    expect(talentChanges(null, plans)).toEqual([]);
    const alike = [...plans, { name: "p.vp", tree: 1, build: "b", picks: { 5: { rank: 1, entry: null } } }];
    expect(new Set(talentChanges(tree, alike).map((c) => c.name)).size).toBe(2);
  });
});

describe("talent advice", () => {
  it("speaks of the character's own points, plan and casts", () => {
    const lines = goalLines("pvp", {
      tree,
      recorded: { 5: { rank: 1, entry: null } },
      plans: [{ name: "pvp", tree: 1, build: "b", picks: { 5: { rank: 2, entry: null } } }],
      spells: [spell("Sprint", ["1"])],
      casts: new Map([["heal", 200]]), // at the coach's minimum
      killers: [{ ability: "Frostbolt", count: 2 }],
    }).join(" ");
    expect(lines).toContain("Sprint 1 to 2");
    expect(lines).not.toContain("not spent"); // no total held is given
    expect(lines).toContain("did not cast it");
    expect(lines).toContain("Frostbolt (2)");
  });
});
