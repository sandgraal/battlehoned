import { describe, expect, it } from "vitest";

import media from "../../fixtures/blizzard/character-media.json";
import equipment from "../../fixtures/blizzard/equipment.json";
import profile from "../../fixtures/blizzard/profile.json";
import { lookupView, type LookupView } from "@/lib/blizzard";
import {
  BLIZZARD_SLOT,
  defaultBracket,
  lookupReadiness,
  parseBracket,
  type LookupReadinessReady,
} from "@/lib/lookupReadiness";
import type { ReadinessSlot } from "@/lib/readiness";
import { loadTable, tableBracketList } from "@/lib/twinkTable";

// Readiness for a looked-up character (M26-22). Every Blizzard answer here is
// constructed (fixtures/blizzard/README.md); the variants each test makes of
// it are constructed too and say what they change. The best-item table is
// the generated src/generated/twink-best.json (scripts/gen_web_twink.py, from
// the recorded wago.tools tables of 1.60.1.70888). Nothing reaches a live
// service.

const SUBSET = "1.60.1.70888";
const NEWEST = "1.60.1.71542";

/** The recorded subset's table only: the Undead warlock at 19 and 29, as before M26-31. */
function onSubset(v: LookupView) {
  return (classId: number, raceId: number, bracket: number | null) =>
    loadTable(classId, raceId, {
      brackets: bracket === null ? [] : [bracket],
      itemIds: (v.items ?? []).flatMap((i) => (i.itemId === null ? [] : [i.itemId])),
      builds: [SUBSET],
    });
}

/** Readiness against the subset build alone. */
function onSubsetReadiness(v: LookupView, asked: number | null = null) {
  return lookupReadiness(v, asked, onSubset(v));
}

const FETCHED = "2026-12-14T12:00:00.000Z";
const Q = { region: "us" as const, first: "Sandgraal", second: "Rizzen" };

function view(over: { profile?: unknown; equipment?: unknown } = {}): LookupView {
  return lookupView(
    Q,
    { profile: over.profile ?? profile, equipment: over.equipment === undefined ? equipment : over.equipment, media },
    FETCHED,
  );
}

function ready(r: ReturnType<typeof lookupReadiness>): LookupReadinessReady {
  if (r.status !== "ready") throw new Error(`not ready: ${r.reason}`);
  return r;
}

function slot(r: LookupReadinessReady, n: number): ReadinessSlot {
  const s = r.view.slots.find((x) => x.slot === n);
  if (!s) throw new Error(`no slot ${n}`);
  return s;
}

/** The constructed equipment with one more row (constructed). */
function withItem(row: Record<string, unknown>): unknown {
  return { ...equipment, equipped_items: [...equipment.equipped_items, row] };
}

/** An equipment row in the fixture's shape (constructed). */
function row(type: string, id: number, name: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    item: { id },
    slot: { type, name: type },
    quality: { type: "UNCOMMON", name: "Uncommon" },
    name,
    ...extra,
  };
}

describe("the generated best-item tables", () => {
  it("are keyed by full build strings, each with its recorded source", () => {
    const t = loadTable(9, 5, { brackets: [], itemIds: [] });
    const builds = Object.keys(t.builds);
    expect(builds).toEqual([NEWEST, SUBSET]);
    for (const b of builds) {
      expect(b).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
      expect(t.builds[b]?.recorded).toContain("wago.tools");
    }
    expect(t.brackets).toEqual([19, 29, 39, 49, 59]);
    expect(tableBracketList()).toEqual(t.brackets);
  });

  it("hold ids, scores and levels only: no icon, no asset, no item source", () => {
    const t = loadTable(9, 5, { brackets: "all", itemIds: [] });
    let seen = 0;
    for (const b of Object.values(t.builds)) {
      for (const scope of b.scopes) {
        for (const lists of Object.values(scope.brackets)) {
          for (const s of lists.slots) {
            // The main hand keeps the best one-handed and two-handed weapons, and a paired slot
            // three more where one of those shown is one of a kind; the site cuts after sharing.
            const paired = [11, 12, 13, 14, 16, 17].includes(s.slot);
            const spare = paired && s.candidates.some((c) => c.unique || c.limit_category) ? 3 : 0;
            expect(s.candidates.length).toBeLessThanOrEqual((s.slot === 16 ? 2 : 1) * (t.top + spare));
            for (const c of s.candidates) {
              seen += 1;
              expect(c.icon).toBeNull();
              expect(c.sources).toEqual([]);
              expect(Number.isInteger(c.item_id)).toBe(true);
              expect(typeof c.score).toBe("number");
              expect(Number.isInteger(c.required_level)).toBe(true);
              if (c.wowhead !== null) expect(c.wowhead).toMatch(/^https:\/\/www\.wowhead\.com\/forever\/item=\d+/);
            }
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(100);
  });

  it("cover every class and race of the shipped config in the newest build, at every bracket", () => {
    const classes = [1, 2, 3, 4, 5, 7, 8, 9, 11];
    for (const c of classes) {
      for (const race of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const t = loadTable(c, race, { brackets: "all", itemIds: [] });
        const scope = t.builds[NEWEST]?.scopes[0];
        expect(scope, `class ${c} race ${race}`).toBeDefined();
        expect(Object.keys(scope?.brackets ?? {})).toEqual(["19", "29", "39", "49", "59"]);
      }
    }
  });

  it("load only the bracket and items asked for", () => {
    const t = loadTable(8, 1, { brackets: [29], itemIds: [4368] });
    const scope = t.builds[NEWEST]?.scopes[0];
    expect(Object.keys(scope?.brackets ?? {})).toEqual(["29"]);
    expect(scope?.available).toEqual([19, 29, 39, 49, 59]);
    expect(Object.keys(scope?.items ?? {}).length).toBeLessThanOrEqual(1);
  });

  it("have a class or race the config has no lists for as no scope (constructed ids)", () => {
    expect(loadTable(6, 5, { brackets: "all", itemIds: [] }).builds[NEWEST]?.scopes).toEqual([]);
    expect(loadTable(9, 10, { brackets: "all", itemIds: [] }).builds[NEWEST]?.scopes).toEqual([]);
  });

  it("name every Blizzard slot word with a client slot number", () => {
    expect(Object.values(BLIZZARD_SLOT).sort((a, b) => a - b)).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
  });
});

describe("the bracket", () => {
  it("is the level's, as twink.default_bracket picks it", () => {
    expect(defaultBracket([19, 29, 39], 30)).toEqual({ bracket: 39, from: "level" });
    expect(defaultBracket([19, 29, 39], 19)).toEqual({ bracket: 19, from: "level" });
    expect(defaultBracket([19, 29, 39], null)).toEqual({ bracket: 19, from: "first" });
    expect(defaultBracket([19, 29, 39], 70)).toEqual({ bracket: 39, from: "last" });
    expect(defaultBracket([], 30)).toBeNull();
  });

  it("is one of the table's brackets when asked (constructed inputs)", () => {
    expect(parseBracket("29")).toBe(29);
    expect(parseBracket("30")).toBeNull();
    expect(parseBracket("29 ")).toBeNull();
    expect(parseBracket("-29")).toBeNull();
    expect(parseBracket("1e3")).toBeNull();
    expect(parseBracket(undefined)).toBeNull();
  });
});

describe("the lookup reads what readiness needs", () => {
  it("takes the level, class and race ids from the profile", () => {
    const v = view();
    expect(v.level).toBe(30);
    expect(v.classId).toBe(9);
    expect(v.raceId).toBe(5);
    // The fixture's rows carry no bonus_list: not returned, so null, never [].
    expect(v.items?.every((i) => i.bonusIds === null)).toBe(true);
  });

  it("reads a bonus_list of whole numbers only (constructed)", () => {
    const v = view({ equipment: withItem(row("OFF_HAND", 15972, "Ritual Stein of the Eagle", { bonus_list: [12718, "x", -1, 1.5] })) });
    expect(v.items?.find((i) => i.slot === "OFF_HAND")?.bonusIds).toEqual([12718]);
  });
});

describe("readiness for the constructed Undead warlock (level 30)", () => {
  it("says the table has no level 39 lists, and offers 19 and 29", () => {
    const r = onSubsetReadiness(view());
    expect(r.status).toBe("missing");
    if (r.status !== "missing") return;
    expect(r.bracket).toBe(39);
    expect(r.brackets).toEqual([19, 29]);
    expect(r.reason).toContain("no gear for level 39");
  });

  const r = ready(onSubsetReadiness(view(), 29));

  it("builds the level 29 view from the table, with the planner and the build", () => {
    expect(r.bracket).toBe(29);
    expect(r.bracketFrom).toBe("asked");
    expect(r.build).toBe("1.60.1.70888");
    expect(r.scopeWords).toBe("undead warlock, affliction weights");
    expect(r.view.bracket).toBe(29);
    expect(r.view.level).toBe(30);
    expect(r.view.weights).toBe("affliction");
    expect(r.view.tablesBuild).toBe("1.60.1.70888");
    expect(r.view.planner).toBe("https://forevertwinking.com/planner?class=warlock&race=undead&bracket=l29");
    expect(r.view.words).toContain("this character is level 30, above the bracket's top level");
    expect(r.view.sourcesAbsent).toContain("QuestieDB");
    expect(r.view.notes.some((n) => n.startsWith("This character is level 30"))).toBe(true);
  });

  it("scores the worn Spidersilk Boots against the bracket's best", () => {
    const feet = slot(r, 8);
    expect(feet.worn?.name).toBe("Spidersilk Boots");
    expect(feet.worn?.score).toBe(11.8);
    expect(feet.best?.name).toBe("Defiler's Cloth Boots");
    expect(feet.best?.score).toBe(13.4);
    expect(feet.verdict).toBe("upgrade");
    expect(feet.gap).toBe(1.6);
    expect(feet.gate?.level).toBe(28);
  });

  it("lists the items the table does not hold as not scored, with why", () => {
    for (const n of [1, 5, 18]) {
      const s = slot(r, n);
      expect(s.verdict).toBe("unknown");
      expect(s.gap).toBeNull();
      expect(s.unscored).toBe("the public game data has no stats for this item");
    }
    // The shirt has no twink slot, so it is not set against anything.
    expect(r.view.slots.some((s) => s.slot === 4)).toBe(false);
  });

  it("counts an empty slot as nothing, so its gap is the best's whole score", () => {
    const legs = slot(r, 7);
    expect(legs.worn).toBeNull();
    expect(legs.verdict).toBe("upgrade");
    expect(legs.gap).toBe(23.15);
  });

  it("works the percentage out over the compared slots only", () => {
    // 3 worn items not scored (Head, Chest, Ranged); every other slot is compared.
    expect(r.view.unknown).toBe(3);
    expect(r.view.atBest).toBe(0);
    // Both hands are empty: a two-hander and an off hand count as one of the two.
    expect(r.view.scored).toBe(r.view.upgrades + 1);
    // Feet holds 11.8 of 13.4; every other compared slot is empty: 11.8 of the best's total.
    const total = r.view.slots
      .filter((s) => s.verdict === "upgrade")
      .reduce((n, s) => n + (s.best?.score ?? 0), 0);
    expect(r.view.percent).toBe(Math.floor((100 * 11.8) / total + 1e-9));
  });
});

describe("readiness rules on constructed gear", () => {
  it("counts a worn item needing a level above the bracket's as nothing (constructed: level 19)", () => {
    const r = ready(onSubsetReadiness(view(), 19));
    const feet = slot(r, 8);
    expect(feet.worn?.aboveCap).toBe(true);
    expect(feet.worn?.requiredLevel).toBe(20);
    expect(feet.verdict).toBe("upgrade");
    expect(feet.gap).toBe(feet.best?.score);
  });

  it("marks the slot at its best when the worn item is the best (constructed)", () => {
    const eq = withItem(row("NECK", 288926, "Constructed Neck"));
    const r = ready(onSubsetReadiness(view({ equipment: eq }), 29));
    const neck = slot(r, 2);
    expect(neck.verdict).toBe("best");
    expect(neck.gap).toBe(0);
    expect(neck.worn?.worn).toBe(true);
  });

  it("does not guess a random suffix Blizzard did not name (constructed)", () => {
    const r = ready(onSubsetReadiness(view({ equipment: withItem(row("OFF_HAND", 15972, "Ritual Stein of the Eagle")) }), 29));
    const off = slot(r, 17);
    expect(off.verdict).toBe("unknown");
    expect(off.unscored).toContain("Blizzard did not say which random suffix");
  });

  it("scores a random-suffix item with the suffix its bonus_list names (constructed)", () => {
    const eq = withItem(row("OFF_HAND", 15972, "Ritual Stein of the Eagle", { bonus_list: [12718] }));
    const off = slot(ready(onSubsetReadiness(view({ equipment: eq }), 29)), 17);
    expect(off.worn?.score).toBe(3.6);
    expect(off.verdict).toBe("upgrade");
    expect(off.gap).toBe(Math.round(((off.best?.score ?? 0) - 3.6) * 100) / 100);
  });

  it("says why when Blizzard returned no equipment (constructed)", () => {
    const r = onSubsetReadiness(view({ equipment: null }), 29);
    expect(r.status).toBe("missing");
    if (r.status === "missing") expect(r.reason).toContain("did not return what the character wears");
  });

  it("says why when the class or race is missing (constructed)", () => {
    const r = onSubsetReadiness(view({ profile: { ...profile, race: undefined } }), 29);
    expect(r.status).toBe("missing");
    if (r.status === "missing") expect(r.reason).toContain("class or race");
  });

  it("says the subset build has no lists for another class, and which it has (constructed: a mage)", () => {
    const mage = { ...profile, character_class: { ...profile.character_class, id: 8, name: "Mage" } };
    const r = onSubsetReadiness(view({ profile: mage }), 29);
    expect(r.status).toBe("missing");
    if (r.status !== "missing") return;
    expect(r.reason).toContain("no lists for this character's class yet");
    expect(r.reason).toContain("these classes: warlock");
    expect(r.brackets).toEqual([]);
  });

  it("sets a hostile item name as text, never markup (constructed)", () => {
    const eq = withItem(row("NECK", 288926, "a\u202eb<script>"));
    const neck = slot(ready(onSubsetReadiness(view({ equipment: eq }), 29)), 2);
    expect(neck.worn?.name).not.toContain("\u202e");
  });
});

describe("readiness on the whole tables of the newest build (M26-31)", () => {
  it("covers a mage of another race at level 39, which the subset never did (constructed: a human mage)", () => {
    const mage = {
      ...profile,
      level: 36,
      character_class: { ...profile.character_class, id: 8, name: "Mage" },
      race: { ...profile.race, id: 1, name: "Human" },
    };
    const r = ready(lookupReadiness(view({ profile: mage })));
    expect(r.build).toBe(NEWEST);
    expect(r.bracket).toBe(39);
    expect(r.bracketFrom).toBe("level");
    expect(r.brackets).toEqual([19, 29, 39, 49, 59]);
    expect(r.scopeWords).toBe("human mage, frost weights");
    expect(r.view.planner).toBe("https://forevertwinking.com/planner?class=mage&race=human&bracket=l39");
  });

  it("gives the Undead warlock the newest build's lists, scoring the worn boots from its tables", () => {
    const r = ready(lookupReadiness(view(), 29));
    expect(r.build).toBe(NEWEST);
    expect(slot(r, 8).worn?.name).toBe("Spidersilk Boots");
    expect(slot(r, 8).worn?.score).toBe(11.8);
  });

  it("still says plainly when a class has no lists (constructed: class id 6)", () => {
    const dk = { ...profile, character_class: { ...profile.character_class, id: 6, name: "Death Knight" } };
    const r = lookupReadiness(view({ profile: dk }), 29);
    expect(r.status).toBe("missing");
    if (r.status === "missing") expect(r.reason).toContain("no lists for this character's class yet");
  });

  it("names the race as the gap when only the race lacks lists (constructed: a goblin warlock)", () => {
    const goblin = { ...profile, race: { ...profile.race, id: 9, name: "Goblin" } };
    const r = lookupReadiness(view({ profile: goblin }), 29);
    expect(r.status).toBe("missing");
    if (r.status !== "missing") return;
    expect(r.reason).toContain("no lists for this character's race (Goblin) yet");
    expect(r.reason).not.toContain("class yet");
  });
});
