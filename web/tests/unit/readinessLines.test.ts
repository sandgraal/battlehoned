import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LookupReadinessView } from "@/components/readiness/Lookup";
import type { LookupItem, LookupView } from "@/lib/blizzard";
import { lookupReadiness, type LookupReadinessReady } from "@/lib/lookupReadiness";
import { nextSteps } from "@/lib/readiness";
import { loadTable } from "@/lib/twinkTable";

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

describe("the worn item with a better random suffix (M31-05)", () => {
  const wearing = (items: LookupItem[]) =>
    lookupReadiness({ name: "Constructed", level: 29, classId: 9, raceId: 5, items } as unknown as LookupView, 29) as LookupReadinessReady;
  function offHand(r: LookupReadinessReady) {
    const found = r.view.slots.find((s) => s.slot === 17);
    if (!found?.best) throw new Error("no off hand list");
    return { ...found, best: found.best };
  }

  it("shows the item to get, by its suffix, in the slot and in Do next", () => {
    // The off hand's listed best, then the same item with a suffix that scores less.
    const best = offHand(wearing([item("MAIN_HAND", 281297)])).best;
    const itemId = best.itemId ?? 0;
    expect(best.suffixId).not.toBeNull();
    const table = loadTable(9, 5, { brackets: [29], itemIds: [itemId] });
    const suffixes = Object.values(table.builds).flatMap((b) => b.scopes.flatMap((s) => Object.entries(s.items[String(itemId)]?.suffixes ?? {})));
    const worse = suffixes.find(([id, s]) => Number(id) !== best.suffixId && s.name !== null && s.score !== null && s.score < (best.score ?? 0));
    if (!worse) throw new Error("no weaker suffix in the table");
    const worseName = worse[1].name ?? "";

    const r = wearing([item("MAIN_HAND", 281297), { ...item("OFF_HAND", itemId), bonusIds: [Number(worse[0])] }]);
    const slot = offHand(r);
    expect([slot.verdict, slot.best.itemId]).toEqual(["upgrade", slot.worn?.itemId]);
    expect(slot.gap).toBeGreaterThan(0);
    expect(slot.worn?.name.endsWith(worseName)).toBe(true);
    expect(slot.best.name).not.toBe(slot.worn?.name);
    // The off hand alone: beside a two-handed weapon's step it is not listed.
    expect(nextSteps({ ...r.view, slots: [slot] }).map((s) => s.item.name)).toEqual([slot.best.name]);

    const out = renderToStaticMarkup(createElement(LookupReadinessView, { readiness: r, bracketHref: (b: number) => `?bracket=${b}` }));
    const row = out.slice(out.indexOf('data-testid="ready-17"'));
    expect(row.slice(0, row.indexOf('class="ready-meta'))).toContain('data-testid="ready-wowhead-best-17"');
    expect(row).toContain("Requires level");
  });
});
