import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LookupReadinessView } from "@/components/readiness/Lookup";
import type { LookupItem, LookupView } from "@/lib/blizzard";
import { lookupReadiness } from "@/lib/lookupReadiness";

// CONSTRUCTED: an Undead warlock set against the recorded level 29 lists. The
// off hand is a random-suffix item whose suffix is not named, so it is not scored.

function item(slot: string, itemId: number): LookupItem {
  return { slot, slotName: slot, itemId, name: null, quality: "uncommon", itemLevel: null, enchantments: [], wowhead: null, bonusIds: null };
}

const readiness = () =>
  lookupReadiness(
    { name: "Constructed", level: 29, classId: 9, raceId: 5, items: [item("MAIN_HAND", 281297), item("OFF_HAND", 15972)] } as unknown as LookupView,
    29,
  );

const html = (ownCharacter: boolean) =>
  renderToStaticMarkup(createElement(LookupReadinessView, { readiness: readiness(), bracketHref: (b: number) => `?bracket=${b}`, ownCharacter }));

describe("a lookup with a worn item that cannot be scored (M31-05)", () => {
  it("offers the app for the player's own character, and says what setting up adds", () => {
    const own = html(true);
    expect(own).toContain('data-testid="setup-button"');
    expect(own).toContain("gear history, talents, matches and backups");
  });

  it("offers nothing to set up for someone else's character, and still says what was not compared", () => {
    const theirs = html(false);
    expect(theirs).not.toContain("setup-button");
    expect(theirs).not.toContain("Set up");
    expect(theirs).toContain("1 worn item could not be scored");
  });

  it("says beside the percentage how many slots it counts and what is left out", () => {
    const line = /data-testid="ready-compared">([^<]*)</.exec(html(false))?.[1];
    expect(line).toMatch(/^Compared on \d+ of 17 slots; \d+ are empty; 1 worn item could not be scored(; \d+ more cannot be compared)?\.$/);
  });

  it("names the site an outside link goes to", () => {
    const out = html(false);
    expect(out).toContain('title="ForeverTwinking: Level 29 planner (outside site), in a new tab"');
    expect(out).toContain("> on Wowhead</span>");
  });
});
