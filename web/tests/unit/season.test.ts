import { describe, expect, it } from "vitest";

import { demoSummaries } from "@/lib/data";
import { classMatchups, enemyClasses, seasonView } from "@/lib/season";
import type { MatchSummary } from "@/lib/types";

const matches = demoSummaries();

function match(over: Partial<MatchSummary>): MatchSummary {
  const base = matches.find((m) => m.status === "final");
  if (!base) throw new Error("the demo needs a final match");
  return { ...base, ...over };
}

describe("seasonView", () => {
  it("counts only final matches, by battleground and by bracket", () => {
    const v = seasonView(matches);
    const finals = matches.filter((m) => m.status === "final");
    expect(v.overall.matches).toBe(finals.length);
    expect(v.provisional).toBe(matches.length - finals.length);
    expect(v.byMap.reduce((n, r) => n + r.matches, 0)).toBe(finals.length);
    expect(v.byBracket.reduce((n, r) => n + r.matches, 0)).toBe(finals.length);
    expect(v.from && v.to && v.from <= v.to).toBe(true);
  });

  it("is empty with no match", () => {
    const v = seasonView([]);
    expect(v.overall.matches).toBe(0);
    expect(v.byClass).toEqual([]);
    expect(v.from).toBeNull();
  });
});

describe("classMatchups", () => {
  it("counts a match once for each class the enemy team had", () => {
    const a = match({
      match_id: "a",
      result: "win",
      classes: [{ class: "ROGUE", kills: 1, deaths: 0 }],
      opponents: [
        { name: "One", realm: "R", class: "ROGUE", kills: 0, deaths: 0 },
        { name: "Two", realm: "R", class: "MAGE", kills: 0, deaths: 0 },
      ],
    });
    const b = match({ match_id: "b", result: "loss", classes: [{ class: "MAGE", kills: 0, deaths: 1 }], opponents: [] });
    const c = match({ match_id: "c", status: "provisional", result: "win", classes: [{ class: "MAGE", kills: 0, deaths: 0 }] });
    const got = classMatchups([a, b, c]);
    expect(got.map((r) => [r.class, r.matches, r.wins, r.losses, r.rate])).toEqual([
      ["MAGE", 2, 1, 1, 0.5],
      ["ROGUE", 1, 1, 0, 1],
    ]);
  });

  it("holds class-level counts only: no opponent name reaches it", () => {
    const text = JSON.stringify(classMatchups(matches));
    for (const m of matches) for (const o of m.opponents) expect(text).not.toContain(o.name);
  });

  it("ignores a class token it does not know", () => {
    const m = match({ classes: [{ class: "DEATHKNIGHT" as never, kills: 0, deaths: 0 }], opponents: [] });
    expect([...enemyClasses(m)]).toEqual([]);
  });
});
