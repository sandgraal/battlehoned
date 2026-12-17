/**
 * M28-12: the old lookup addresses, the outbound guide links, the prep figures. Constructed inputs only.
 */

import { describe, expect, it } from "vitest";

import matches from "../../fixtures/matches.json";
import { lookupHref } from "@/components/crew/crew";
import { classGuides, mapGuides } from "@/lib/guides";
import { searchFromLookup } from "@/lib/lookupRedirect";
import { prepView } from "@/lib/prep";
import type { MatchSummary } from "@/lib/types";

describe("the old lookup address", () => {
  it("keeps the character, region and bracket", () => {
    expect(searchFromLookup({ region: "eu", name: "Sandgraal", realm: "Rizzen", bracket: "29" })).toBe(
      "/search?q=Sandgraal+Rizzen&type=character&region=eu&bracket=29",
    );
    expect(searchFromLookup({})).toBe("/search");
    expect(searchFromLookup({ name: ["a", "b"] })).toBe("/search");
  });

  it("is not where a crew player's link goes", () => {
    expect(lookupHref({ name: "Ann", realm: "Bee" })).toBe("/search?q=Ann+Bee&type=character");
    expect(lookupHref({ name: "Ann", realm: null })).toBeNull();
  });
});

describe("guides", () => {
  it("links the battlegrounds and classes it knows, and nothing else", () => {
    expect(mapGuides("Warsong Gulch")[0]?.href).toBe("https://warcraft.wiki.gg/wiki/Warsong_Gulch");
    expect(mapGuides("../evil")).toEqual([]);
    expect(classGuides("ROGUE")[1]?.href).toBe("https://www.wowhead.com/forever/search?q=Rogue");
    expect(classGuides("NOPE")).toEqual([]);
  });
});

describe("before a fight", () => {
  const all = matches as unknown as MatchSummary[];

  it("counts each battleground from finished matches only", () => {
    const prep = prepView(all, {});
    const done = all.filter((m) => m.status === "final");
    expect(prep.maps.reduce((n, m) => n + m.matches, 0)).toBe(done.length);
    expect(prep.maps.reduce((n, m) => n + m.wins, 0)).toBe(done.filter((m) => m.result === "win").length);
    for (const m of prep.maps) expect(done.find((d) => d.match_id === m.lastMatch)?.map).toBe(m.map);
    expect(prepView([], {})).toEqual({ maps: [], classes: [] });
  });
});
