import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import deathsRow from "../../fixtures/practice/deaths/log-practice.json";
import oldRow from "../../fixtures/reports/log-practice.json";
import spellsRow from "../../fixtures/reports/char-spells.json";
import { Deaths } from "@/components/practice/Deaths";
import type { CharSpellsReport, PracticeReport } from "@/generated/reports";
import { adviceFor, bareName, barSpells, deathsView, isDeathsBody } from "@/lib/death-review";

// web/fixtures/practice/deaths/: real `log practice --character` output on the
// captured open-world slice in which a rogue kills the owner twice (M28-14).
const report = deathsRow.body as unknown as PracticeReport;
const spells = spellsRow.body as unknown as CharSpellsReport;

describe("your deaths against your bars", () => {
  it("lists the two deaths, newest first, with what hit last", () => {
    const view = deathsView(report, spells);
    expect(view.known).toBe(true);
    expect(view.deaths.map((d) => d.clock)).toEqual(["13:15:38", "13:15:18"]);
    const first = view.deaths[1];
    expect(first?.killedBy).toBe("a player (melee)");
    expect(first?.enemy).toBe("player");
    expect(first?.debuffs).toEqual(["Cheap Shot"]);
    expect(first?.cast.map((s) => s.name)).toContain("Shoot");
    expect(first?.tried.find((s) => s.name === "Will of the Forsaken")?.reasons).toEqual(["Can't do that while stunned"]);
  });

  it("names the spells on your bars you did not use, never as available", () => {
    const view = deathsView(report, spells);
    const first = view.deaths[1];
    // Fear and Curse of Weakness sit on bars and were not pressed; spells cast
    // or tried (Shoot, Will of the Forsaken) are not listed.
    expect(first?.notUsed).toContain("Fear");
    expect(first?.notUsed).toContain("Curse of Weakness");
    expect(first?.notUsed).not.toContain("Shoot");
    expect(first?.notUsed).not.toContain("Will of the Forsaken");
    const html = renderToStaticMarkup(<Deaths view={view} />);
    expect(html).not.toMatch(/was available/i);
    expect(html).toContain("does not say whether a spell was");
    expect(first?.advice.join(" ")).toContain("while you could not act");
  });

  it("says the bars are not known without a spells report", () => {
    const view = deathsView(report, null);
    expect(view.deaths[0]?.notUsed).toBeNull();
    expect(renderToStaticMarkup(<Deaths view={view} />)).toContain("sync your spells");
  });

  it("reads a report from an older wowlab as not known, and one with no death as none", () => {
    const old = { ...(oldRow.body as unknown as PracticeReport) } as Record<string, unknown>;
    delete old.deaths;
    const view = deathsView(old as unknown as PracticeReport, spells);
    expect(view.known).toBe(false);
    expect(isDeathsBody(old)).toBe(false);
    expect(renderToStaticMarkup(<Deaths view={view} />)).toContain("update it and sync again");
    const none = deathsView(oldRow.body as unknown as PracticeReport, spells);
    expect(none.known).toBe(true);
    expect(renderToStaticMarkup(<Deaths view={none} />)).toContain("No deaths of yours");
  });

  it("matches spell names without their rank, and keeps only active spells on a bar or key", () => {
    expect(bareName("Shadow Bolt(Rank 2)")).toBe("shadow bolt");
    expect(bareName("Shadow Bolt (Rank 2)")).toBe("shadow bolt");
    const bars = barSpells(spells) ?? [];
    expect(bars).toContain("Corruption");
    expect(bars.length).toBeGreaterThan(0);
  });

  it("shows hostile text as text (constructed)", () => {
    const hostile = structuredClone(report) as unknown as Record<string, unknown>;
    const deaths = hostile.deaths as Record<string, unknown>[];
    (deaths[0] as Record<string, unknown>).debuffs = ["<script>a‮b</script>"];
    const html = renderToStaticMarkup(<Deaths view={deathsView(hostile as unknown as PracticeReport, spells)} />);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("‮");
  });

  it("advises from facts alone (constructed)", () => {
    expect(adviceFor({ cast: [], tried: [], debuffs: [], notUsed: null, fightSeconds: 3 })).toEqual([
      "You cast nothing in this fight: check that your main spells are on keys you can reach.",
    ]);
  });
});
