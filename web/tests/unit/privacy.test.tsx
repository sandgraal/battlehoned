import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PublicRecapView } from "@/components/PublicRecapView";
import { demoSource, demoSummaries } from "@/lib/data";
import { toPublicRecap } from "@/lib/privacy";
import type { MatchSummary } from "@/lib/types";
import { publicRecapFromRow } from "@/lib/validate";

import { constructedRow } from "./rows";

// ADR-0050 decision 7: a public recap shows the player's own figures and
// class-level counts, never another player's name.

/** Every opponent and killer name across the fixtures. */
function opponentNames(matches: MatchSummary[]): string[] {
  const names = new Set<string>();
  for (const m of matches) {
    for (const o of m.opponents) names.add(o.name);
    for (const d of m.killed_by) names.add(d.killer_name);
  }
  return [...names];
}

describe("public recap privacy", () => {
  const matches = demoSummaries();
  const names = opponentNames(matches);

  it("the fixtures name opponents, so the checks below can fail", () => {
    expect(names.length).toBeGreaterThan(3);
    for (const m of matches) expect(m.opponents.length).toBeGreaterThan(0);
  });

  it.each(matches.map((m) => [m.match_id, m] as const))(
    "%s: the public projection holds no opponent name",
    (_id, m) => {
      const json = JSON.stringify(toPublicRecap(m));
      for (const name of names) expect(json).not.toContain(name);
    },
  );

  it.each(matches.map((m) => [m.match_id, m] as const))(
    "%s: the rendered public recap holds no opponent name",
    (_id, m) => {
      const html = renderToStaticMarkup(<PublicRecapView recap={toPublicRecap(m)} />);
      for (const name of names) expect(html).not.toContain(name);
      // ...and it does show the player's own figures.
      expect(html).toContain(m.player.name);
      expect(html).toContain(m.stats.damage.toLocaleString("en-US"));
    },
  );

  it("the demo source hands the recap page the public shape only", async () => {
    for (const m of matches) {
      const recap = await demoSource().getPublicRecap(m.match_id);
      expect(recap).not.toBeNull();
      expect(recap).not.toHaveProperty("opponents");
      for (const d of recap?.killed_by ?? []) expect(d).not.toHaveProperty("killer_name");
      const json = JSON.stringify(recap);
      for (const name of names) expect(json).not.toContain(name);
    }
  });

  it("a database row that leaks names is cut back to the allowlist", () => {
    // Constructed: a public_recap row that wrongly carries the private
    // summary, the opponent list and the killers.
    const m = matches[0];
    if (!m) throw new Error("no fixtures");
    const leaky = {
      ...constructedRow(),
      summary: m,
      opponents: m.opponents,
      killers: m.killed_by,
      killed_by: m.killed_by,
    };
    const recap = publicRecapFromRow(leaky);
    const json = JSON.stringify(recap);
    for (const name of names) expect(json).not.toContain(name);
    const html = renderToStaticMarkup(<PublicRecapView recap={recap} />);
    for (const name of names) expect(html).not.toContain(name);
  });

  it("an unclaimed row's name is never read, even if one leaks into it", () => {
    const recap = publicRecapFromRow({ ...constructedRow(), character_claimed: false });
    expect(recap.player.name).toBeNull();
    expect(renderToStaticMarkup(<PublicRecapView recap={recap} />)).not.toContain("Tinkerspark");
  });

  it("an unclaimed character's recap shows no name, only class and level", () => {
    // As the database returns it: the placeholder name, no realm or region.
    const recap = publicRecapFromRow({
      ...constructedRow(),
      character_claimed: false,
      character_name: "an unclaimed character",
      character_realm: null,
      character_region: null,
    });
    expect(recap.player.name).toBeNull();
    expect(recap.player.realm).toBeNull();
    expect(recap.player.class).toBe("MAGE");
    expect(recap.player.level).toBe(29);
    const html = renderToStaticMarkup(<PublicRecapView recap={recap} />);
    expect(html).toContain("An unclaimed character");
    expect(html).toContain("level 29 Mage");
    expect(html).not.toContain("Tinkerspark");
  });

  it("a match with no level says nothing about it, and never the character's level now", () => {
    // Constructed: a row of a match sent with its level marked unknown (M26-42).
    const recap = publicRecapFromRow({ ...constructedRow(), level: null, bracket: null });
    expect(recap.player.level).toBeNull();
    const html = renderToStaticMarkup(<PublicRecapView recap={recap} />);
    expect(html).not.toContain("unknown");
    expect(html).not.toMatch(/level 29|undefined|null/);
  });

  it("an unknown or malformed id finds nothing", async () => {
    expect(await demoSource().getPublicRecap("no-such-match")).toBeNull();
    expect(await demoSource().getPublicRecap("../../etc/passwd")).toBeNull();
    expect(await demoSource().getPublicRecap("")).toBeNull();
  });
});
