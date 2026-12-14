import { describe, expect, it } from "vitest";

import { demoSummaries } from "@/lib/data";
import { buildHistory } from "@/lib/history";

describe("buildHistory", () => {
  const all = demoSummaries();
  const history = buildHistory(all);
  const final = all.filter((m) => m.status === "final");

  it("lists every match, newest first", () => {
    expect(history.matches).toHaveLength(all.length);
    const times = history.matches.map((m) => m.started_at);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it("counts only final matches toward the win rate", () => {
    expect(all.some((m) => m.status === "provisional")).toBe(true);
    expect(history.overall.matches).toBe(final.length);
    const wins = final.filter((m) => m.result === "win").length;
    expect(history.overall.wins).toBe(wins);
    expect(history.overall.rate).toBeCloseTo(wins / final.length);
  });

  it("splits by battleground and by bracket, and the splits add up", () => {
    const sum = (rows: { matches: number }[]) => rows.reduce((n, r) => n + r.matches, 0);
    expect(sum(history.byMap)).toBe(final.length);
    expect(sum(history.byBracket)).toBe(final.length);
    expect(history.byMap.map((r) => r.key).sort()).toEqual(["Arathi Basin", "Warsong Gulch"]);
    expect(history.byBracket.map((r) => r.key).sort()).toEqual(["10-19", "20-29"]);
  });

  it("keeps a running record against each opponent and class", () => {
    const kills = final.flatMap((m) => m.opponents).reduce((n, o) => n + o.kills, 0);
    expect(history.opponents.reduce((n, o) => n + o.kills, 0)).toBe(kills);
    expect(history.classes.reduce((n, c) => n + c.kills, 0)).toBe(kills);
    const met = history.opponents.find((o) => o.matches > 1);
    expect(met).toBeDefined();
  });

  it("an empty history has a zero rate, not NaN", () => {
    const empty = buildHistory([]);
    expect(empty.overall.rate).toBe(0);
    expect(empty.byMap).toEqual([]);
  });
});
