import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import deathsRow from "../../fixtures/practice/deaths/log-practice.json";
import emptyRow from "../../fixtures/reports/log-practice.json";
import spellsRow from "../../fixtures/reports/char-spells.json";
import { Deaths } from "@/components/practice/Deaths";
import type { CharSpellsReport, PracticeReport } from "@/generated/reports";
import { adviceFor, bareName, barSpells, deathsView, isDeathsBody } from "@/lib/death-review";

// web/fixtures/practice/deaths/: real `log practice --character` output on the
// captured open-world slice in which a rogue kills the owner twice (M28-14).
const report = deathsRow.body as unknown as PracticeReport;
const spells = spellsRow.body as unknown as CharSpellsReport;

function must<T>(v: T | null): T {
  if (v === null) throw new Error("no view");
  return v;
}

function viewOf(spellsReport: CharSpellsReport | null = spells) {
  return must(deathsView(report, spellsReport));
}

describe("your deaths against your bars", () => {
  it("lists the two deaths, newest first, with what hit last", () => {
    const view = viewOf();
    expect(view.deaths.map((d) => d.clock)).toEqual(["13:15:38", "13:15:18"]);
    const first = view.deaths[1];
    expect(first?.killedBy).toBe("a player (melee)");
    expect(first?.enemy).toBe("player");
    expect(first?.debuffs).toEqual(["Cheap Shot"]);
    expect(first?.cast.map((s) => s.name)).toContain("Shoot");
    expect(first?.tried.find((s) => s.name === "Will of the Forsaken")?.reasons).toEqual(["Can't do that while stunned"]);
  });

  it("names the spells on your bars you did not use, never as available", () => {
    const view = viewOf();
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
    const view = viewOf(null);
    expect(view.deaths[0]?.notUsed).toBeNull();
    expect(renderToStaticMarkup(<Deaths view={view} />)).toContain("sync your spells");
  });

  it("gives no view for a body with no deaths list, and says none for an empty one", () => {
    const bare = { ...(emptyRow.body as unknown as PracticeReport) } as Record<string, unknown>;
    delete bare.deaths;
    expect(deathsView(bare as unknown as PracticeReport, spells)).toBeNull();
    expect(isDeathsBody(bare)).toBe(false);
    const none = deathsView(emptyRow.body as unknown as PracticeReport, spells);
    expect(none).not.toBeNull();
    expect(renderToStaticMarkup(<Deaths view={must(none)} />)).toContain("No deaths of yours");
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
    (deaths[0] as Record<string, unknown>).debuffs = ["<script>a\u202eb</script>"];
    const html = renderToStaticMarkup(<Deaths view={must(deathsView(hostile as unknown as PracticeReport, spells))} />);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("\u202e");
  });

  it("says nothing is unused when the report left spells out of a fight (constructed)", () => {
    const cut = structuredClone(report) as unknown as Record<string, unknown>;
    const deaths = cut.deaths as Record<string, unknown>[];
    (deaths[0] as Record<string, unknown>).spells_left_out = 3;
    const v = must(deathsView(cut as unknown as PracticeReport, spells));
    const first = v.deaths[1];
    expect(first?.notUsed).toBeNull();
    expect(first?.notUsedWhy).toBe("too-many");
    expect(renderToStaticMarkup(<Deaths view={v} />)).toContain("more spells than the report keeps");
    expect(v.deaths[0]?.notUsed).not.toBeNull();
  });

  it("advises from facts alone (constructed)", () => {
    expect(adviceFor({ cast: [], tried: [], debuffs: [], notUsed: null, fightSeconds: 3 })).toEqual([
      "You cast nothing in this fight: check that your main spells are on keys you can reach.",
    ]);
  });
});
