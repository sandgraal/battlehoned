import { describe, expect, it } from "vitest";

import gearRow from "../../fixtures/character/level-30/char-gear.json";
import historyRow from "../../fixtures/character/level-30/char-history.json";
import simcRow from "../../fixtures/character/level-30/char-simc.json";
import spellsRow from "../../fixtures/character/level-30/char-spells.json";
import twinkRow from "../../fixtures/character/level-30/char-twink.json";
import talentsRow from "../../fixtures/character/level-30/talents-char.json";
import edgeGearRow from "../../fixtures/character/edge/char-gear.json";
import edgeHistoryRow from "../../fixtures/character/edge/char-history.json";
import {
  banner,
  largeIcon,
  nsToIso,
  oneDecimal,
  attempt,
  paperdoll,
  PAPERDOLL,
  playerNotes,
  quality,
  safeUrl,
  sentence,
  simcView,
  siteButtons,
  siteMark,
  spellsView,
  talentsView,
  timelineView,
  todayView,
  twinkView,
} from "@/lib/character";
import { readReport, type CharGearReport } from "@/lib/reports";

// The fixtures are real `--json` output of the CLI on the repository's
// captured install, as report rows (fixtures/character/README.md).

function must<T>(v: T | null): T {
  if (v === null) throw new Error("fixture does not have its kind's shape");
  return v;
}

const gear = must(readReport("char gear", gearRow.body));
const twink = must(readReport("char twink", twinkRow.body));
const talents = must(readReport("talents char", talentsRow.body));
const spells = must(readReport("char spells", spellsRow.body));
const history = must(readReport("char history", historyRow.body));
const simc = must(readReport("char simc", simcRow.body));

describe("small helpers", () => {
  it("turns a report's nanoseconds into ISO time", () => {
    expect(nsToIso(1796090400000000000)).toBe("2026-12-01T02:00:00.000Z");
    expect(nsToIso(null)).toBeNull();
    expect(nsToIso(0)).toBeNull();
    // M25-73: a time beyond what a Date reaches is no date, not a RangeError.
    expect(nsToIso(1e13 * 1e9)).toBeNull();
  });

  it("accepts only wow.zamimg.com icons, as the large size", () => {
    expect(largeIcon("https://wow.zamimg.com/images/wow/icons/medium/inv_shirt_02.jpg")).toBe(
      "https://wow.zamimg.com/images/wow/icons/large/inv_shirt_02.jpg",
    );
    expect(largeIcon("https://evil.example/images/wow/icons/medium/inv_shirt_02.jpg")).toBeNull();
    expect(largeIcon("https://wow.zamimg.com/images/wow/icons/medium/../x.jpg")).toBeNull();
    expect(largeIcon("javascript:alert(1)")).toBeNull();
    expect(largeIcon(null)).toBeNull();
  });

  it("follows only http(s) links", () => {
    expect(safeUrl("https://www.wowhead.com/forever/item=4344")).toBe("https://www.wowhead.com/forever/item=4344");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("not a url")).toBeNull();
  });

  it("reads quality as a word or the client's number", () => {
    expect(quality("Uncommon")).toBe("uncommon");
    expect(quality(3)).toBe("rare");
    expect(quality("Mythic")).toBe("unknown");
    expect(quality(null)).toBe("unknown");
  });

  it("shows the [verify] marker once, in the player's words", () => {
    expect(playerNotes(["a [verify] b.", "c [verify]."])).toEqual(["a (not yet confirmed) b.", "c."]);
    const remarks = talentsView(talents).remarks.join(" ");
    expect(remarks).not.toContain("[verify]");
    expect(remarks).toContain("(not yet confirmed)");
  });

  it("formats figures and sentences", () => {
    expect(oneDecimal(28.0625)).toBe("28.1");
    expect(oneDecimal(null)).toBe("—");
    expect(sentence("the slot is empty")).toBe("The slot is empty.");
    expect(sentence("Done.")).toBe("Done.");
    expect(siteMark("Journey Companion")).toBe("JC");
    expect(siteMark("Wowhead")).toBe("WO");
  });
});

describe("the banner", () => {
  it("names the character as the game does, with its class and guild", () => {
    const b = banner(gear);
    expect(b.name).toBe("Sandgraal Rizzen");
    expect(b.level).toBe(30);
    expect(b.classToken).toBe("WARLOCK");
    expect(b.line).toBe("Level 30 · Undead Warlock");
    expect(b.itemLevel).toBe("28.1");
    expect(b.guild).toBe("Booty Bay Cartel");
    expect(b.guildUrl).toMatch(/^https:\/\/worldofwarcraft\.blizzard\.com\//);
    expect(b.region).toBe("US");
    expect(b.savedAt).toBe("2026-12-01T02:00:00.000Z");
  });

  it("falls back to the folder name and the class token", () => {
    const bare: CharGearReport = {
      ...gear,
      game_name: "",
      first_name: "",
      second_name: null,
      names: { build: null, spec: null, race: null, class_name: null },
      links: { ...gear.links, guild: null, guild_link: null },
    };
    const b = banner(bare);
    expect(b.name).toBe("Sandgraal-Rizzen");
    expect(b.className).toBe("Warlock");
    expect(b.guild).toBeNull();
  });
});

describe("the paperdoll", () => {
  const doll = paperdoll(gear, twink);

  it("lays out every slot once, as the character window does", () => {
    const all = [...doll.left, ...doll.right, ...doll.bottom].map((s) => s.slot).sort((a, b) => a - b);
    expect(all).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
    expect(doll.left.map((s) => s.slot)).toEqual([...PAPERDOLL.left]);
    expect(doll.worn).toBe(17);
  });

  it("carries name, quality, item level, the Wowhead link and the icon", () => {
    const shirt = doll.left.find((s) => s.slot === 4);
    expect(shirt).toMatchObject({
      name: "Brown Linen Shirt",
      quality: "common",
      itemLevel: 7,
      wowhead: "https://www.wowhead.com/forever/item=4344",
      icon: "https://wow.zamimg.com/images/wow/icons/large/inv_shirt_02.jpg",
      empty: false,
    });
    const waist = doll.right.find((s) => s.slot === 6);
    expect(waist?.quality).toBe("rare");
  });

  it("marks empty slots and twink gaps", () => {
    const off = doll.bottom.find((s) => s.slot === 17);
    expect(off?.empty).toBe(true);
    expect(off?.slotName).toBe("Off Hand");
    expect(off?.gap).toBe(13.3);
    expect(doll.right.find((s) => s.slot === 7)?.gap).toBe(5.15);
    // Not scored: no gap is claimed.
    expect(doll.left.find((s) => s.slot === 1)?.gap).toBeNull();
  });

  it("draws no gaps without the twink report", () => {
    const plain = paperdoll(gear);
    expect([...plain.left, ...plain.right, ...plain.bottom].every((s) => s.gap === null)).toBe(true);
  });
});

describe("twink gaps", () => {
  const view = twinkView(twink);

  it("sums the upgrades for the bracket", () => {
    expect(view.bracket).toBe(39);
    // Seven slots can do better, but the two-hander (+2) and the off hand (+13.3) cannot both be worn.
    expect(view.upgrades).toBe(6);
    expect(view.totalGap).toBe(25.5);
    expect(view.planner).toMatch(/^https:\/\/forevertwinking\.com\/planner/);
  });

  it("lists each slot's worn item, best candidate and verdict", () => {
    const legs = view.rows.find((r) => r.slot === 7);
    expect(legs?.verdict).toBe("upgrade");
    expect(legs?.worn?.name).toBe("Filigreed Shadow Leggings");
    expect(legs?.best?.name).toBe("Shadow Leggings");
    expect(legs?.best?.stats).toContain("intellect");
    const head = view.rows.find((r) => r.slot === 1);
    expect(head?.verdict).toBe("unknown");
    expect(head?.gap).toBeNull();
  });

  it("shows the report's verdict 'best' as best, even when the first candidate is not the worn item", () => {
    // Constructed from the fixture: the legs' worn item scores as much as the
    // first candidate, so the report says "best", but the first candidate is
    // another item and is not marked worn.
    const copy = structuredClone(twink) as unknown as {
      twink: { slots: { slot: number; verdict: string; gap: number | null; candidates: { worn: boolean }[] }[] };
    };
    const legs = copy.twink.slots.find((s) => s.slot === 7);
    if (!legs) throw new Error("no legs");
    legs.verdict = "best";
    legs.gap = 0;
    expect(legs.candidates[0]?.worn).toBe(false);
    const row = twinkView(copy as unknown as typeof twink).rows.find((r) => r.slot === 7);
    expect(row?.verdict).toBe("best");
    expect(row?.gap).toBeNull();
  });
});

describe("talents", () => {
  const view = talentsView(talents, gear);

  it("draws three trees with the recorded ranks", () => {
    expect(view.trees.map((t) => [t.label, t.spent])).toEqual([
      ["Left", 21],
      ["Middle", 0],
      ["Right", 0],
    ]);
    expect(view.spent).toBe(21);
    expect(view.pool).toBe(51);
    const corruption = view.trees[0]?.cells.find((c) => c.name === "Improved Corruption");
    expect(corruption).toMatchObject({ rank: 5, maxRank: 5, row: 1 });
    expect(view.trees[0]?.columns).toBe(4);
    expect(view.loadout).toBe("CIdBa0K/6fjlwoPQnhZ43PxtUAAAAAAgZmLwcBMzFcB");
    expect(view.link).toMatch(/^https:\/\/wowforeverbuilds\.com\//);
  });

  it("names a node's prerequisite as the node its edge leads from", () => {
    // The fixture's edge runs Amplify Curse to Curse of Exhaustion.
    const cells = view.trees[0]?.cells ?? [];
    expect(cells.find((c) => c.name === "Curse of Exhaustion")?.requires).toEqual(["Amplify Curse"]);
    expect(cells.find((c) => c.name === "Amplify Curse")?.requires).toEqual([]);
  });

  it("keeps the planner link with no talents report", () => {
    const none = talentsView(null, gear);
    expect(none.trees).toEqual([]);
    expect(none.link).toMatch(/wowforeverbuilds/);
  });

  it("names the missing tables when the tree is not drawn", () => {
    const missing = talentsView({ ...talents, tree: null, plan: null, tables_missing: ["TraitTree"] });
    expect(missing.trees).toEqual([]);
    expect(missing.missing).toEqual(["TraitTree"]);
  });
});

describe("spells", () => {
  it("groups the spellbook by tab, with keys", () => {
    const view = spellsView(spells);
    expect(view.total).toBe(64);
    expect(view.noKey).toBe(19);
    expect(view.viaMacro).toBe(3);
    expect(view.tabs.map((t) => t.label)).toEqual(["Tab 1", "Tab 2", "Tab 3", "Tab 4"]);
    const cannibalize = view.tabs[0]?.spells.find((s) => s.name === "Cannibalize");
    expect(cannibalize?.keys).toEqual(["="]);
    expect(cannibalize?.subtext).toBe("Racial");
  });

  it("filters to spells with a key, or with none", () => {
    const keyed = spellsView(spells, "key").tabs.flatMap((t) => t.spells);
    expect(keyed.length).toBe(spellsView(spells).withKey);
    expect(keyed.every((s) => s.keys.length > 0)).toBe(true);
    const bare = spellsView(spells, "no-key").tabs.flatMap((t) => t.spells);
    expect(bare.length).toBe(19);
    expect(bare.every((s) => s.noKey && !s.passive)).toBe(true);
  });
});

describe("Today", () => {
  it("shows the note and the professions read-only", () => {
    const view = todayView(gear);
    expect(view.note).toMatch(/^Level 30 now/);
    expect(view.professions.find((p) => p.name === "Tailoring")).toMatchObject({ rank: 133, max: 150, pct: 89 });
    expect(view.professions.some((p) => p.name === "Skill line 356")).toBe(true);
    expect(view.absent.length).toBe(1);
    // Constructed bags in the fixture (its README): 1 of 20 general slots free.
    expect(view.bags).toEqual({ free: 1, slots: 20, scope: "in general bags", nearlyFull: true });
    expect(view.bagsAbsent).toBeNull();
  });

  it("is empty without a Today block", () => {
    expect(todayView({ ...gear, today: null }).professions).toEqual([]);
  });
});

describe("SimulationCraft", () => {
  it("keeps the profile to copy and draws what was left out", () => {
    const view = simcView(simc);
    expect(view.text).toContain('warlock="Sandgraal"');
    expect(view.shownText).toBe(view.text);
    expect(view.leftOut).toEqual([]);
    const left = simcView({ ...simc, profile: { ...simc.profile, left_out: [{ what: "name", why: "the record holds none" }] } });
    expect(left.leftOut).toEqual(["name: the record holds none"]);
  });
});

describe("a body wrong deeper than the shape check", () => {
  it("is read as missing, not thrown at the page", () => {
    const broken = { ...twink, twink: { ...twink.twink, slots: [{ slot: 1, candidates: null, gap: "x" }] } };
    const view = twinkView(broken as unknown as typeof twink);
    expect(view.rows).toEqual([
      expect.objectContaining({ slot: 1, candidates: [], gap: null, verdict: "unknown" }),
    ]);
    expect(attempt(() => twinkView(twink)).ok).toBe(true);
  });
});

describe("links", () => {
  it("are site buttons for profiles and tools, http(s) only", () => {
    const buttons = siteButtons(gear, twink);
    expect(buttons.filter((b) => b.group === "profiles").map((b) => b.siteName)).toEqual([
      "Armory",
      "Journey Companion",
    ]);
    expect(buttons.filter((b) => b.group === "tools").map((b) => b.label)).toEqual([
      "See it dressed",
      "See my look",
      "Open my talents",
      "Plan the 39 bracket",
    ]);
    const hostile = siteButtons({
      ...gear,
      purist: { link: "x", site: "x", site_name: "X", label: "X", url: "javascript:alert(1)", left_out: [] },
    });
    expect(hostile.some((b) => b.url.startsWith("javascript"))).toBe(false);
  });
});

describe("the timeline", () => {
  const view = timelineView(history);

  it("lists the saves newest first, with what changed", () => {
    expect(view.entries.map((e) => e.level)).toEqual([30, 13]);
    expect(view.levelFrom).toBe(13);
    expect(view.levelTo).toBe(30);
    expect(view.itemLevelFrom).toBe("8.2");
    expect(view.itemLevelTo).toBe("28.1");
    const latest = view.entries[0];
    expect(latest?.live).toBe(true);
    expect(latest?.levelGain).toBe(17);
    const kinds = new Set(latest?.changes.map((c) => c.kind));
    expect(kinds).toEqual(new Set(["gear", "profession", "talents"]));
    // The same shirt, another instance: listed, as the report lists it.
    expect(latest?.changes.map((c) => c.text)).toContain("Shirt: Brown Linen Shirt, crafter field");
    expect(latest?.changes.some((c) => c.text === "Off Hand: emptied")).toBe(true);
    expect(view.entries[1]?.first).toBe(true);
  });
});

describe("the review's edge cases (constructed: fixtures/character/edge)", () => {
  it("keeps a same-item upgrade the report lists", () => {
    const h = must(readReport("char history", edgeHistoryRow.body));
    const latest = timelineView(h).entries[0];
    expect(latest?.changes.map((c) => c.text)).toEqual(["Feet: Spidersilk Boots, item level 25 → 30"]);
    const other = { ...h, rows: h.rows.map((r) => ({ ...r, gear_changes: r.gear_changes.map((g) => ({ ...g, differs: ["enchant", "gems"] })) })) };
    const text = timelineView(other).entries[0]?.changes[0]?.text;
    expect(text).toBe("Feet: Spidersilk Boots, enchant, gems");
  });

  it("reads a gear report with no today block", () => {
    const body: unknown = edgeGearRow.body;
    expect("today" in (body as Record<string, unknown>)).toBe(false);
    const g = must(readReport("char gear", body));
    expect(todayView(g).professions).toEqual([]);
    expect(banner(g).name).toBe("Sandgraal Rizzen");
  });
});

describe("banner on gear the lab-addon kept (M25-73)", () => {
  it("keeps Last saved as the file's save and adds the gear's own time", () => {
    const plain = banner(gear);
    expect(plain.gearKeptAt).toBeNull();
    const kept = banner({ ...gear, gear_kept: true, gear_gathered_at_ns: 1797789600 * 1e9 });
    expect(kept.gearKeptAt).toBe("2026-12-20T18:00:00.000Z");
    expect(kept.savedAt).toBe(plain.savedAt);
  });
});

describe("kept gear with a time no date holds (M25-73)", () => {
  it("reads as no date in the banner and the readiness view", () => {
    const huge = 1e13 * 1e9;
    expect(banner({ ...gear, gear_kept: true, gear_gathered_at_ns: huge }).gearKeptAt).toBeNull();
  });
});
