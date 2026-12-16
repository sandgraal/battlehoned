import { describe, expect, it } from "vitest";

import { demoSummaries } from "@/lib/data";
import { creatures, enemyClassReports, findings, rivals } from "@/lib/enemies";
import { getMatchBook } from "@/lib/matchbook";
import { summaryOf } from "@/lib/myhistory";
import type { SegmentsView, SegmentView } from "@/lib/practice-segments";

describe("the demo's match book", () => {
  it("belongs to the demo character, and no one else", async () => {
    const own = await getMatchBook("sandgraal-rizzen", {});
    expect(own.kind === "ok" && own.matches.length).toBe(demoSummaries().length);
    const other = await getMatchBook("sandgraal-rizzen-13", {});
    expect(other.kind === "ok" && other.matches).toEqual([]);
    expect((await getMatchBook("nobody", {})).kind).toBe("not-found");
  });
});

describe("enemies", async () => {
  const book = await getMatchBook("sandgraal-rizzen", {});
  if (book.kind !== "ok") throw new Error("no demo book");
  const { matches, deaths } = book;

  it("counts killing blows and their spells per class, finals only", () => {
    const warrior = enemyClassReports(matches, deaths).find((c) => c.class === "WARRIOR");
    const finals = matches.filter((m) => m.status === "final");
    const died = finals.flatMap((m) => deaths[m.match_id] ?? []).filter((d) => d.class === "WARRIOR");
    expect(warrior?.spells).toEqual([{ name: "Mortal Strike", count: died.length }]);
    expect(rivals(matches, deaths).find((r) => r.name === "Grimfang")?.spells[0]?.name).toBe("Mortal Strike");
  });

  it("says nothing with no matches, and only counted things with some", () => {
    expect(findings([], {})).toEqual([]);
    for (const f of findings(matches, deaths)) expect(f.detail).toMatch(/\d/);
  });
});

describe("summaryOf", () => {
  const row = {
    id: "00000000-0000-4000-8000-000000000001",
    match_id: "m",
    status: "final",
    result: "loss",
    map_name: "Warsong Gulch",
    started_at: "2026-12-01T00:00:00Z",
    bracket: "20-29",
    duration_seconds: 10,
    damage: 1,
    healing: 0,
    killing_blows: 0,
    deaths: 2,
    character_id: "c",
    opponents: [{ name: "A-Realm", class_name: "Rogue", wins: 0, losses: 1 }],
    killers: [
      { name: "A-Realm", spell: "Ambush", at_seconds: 4 },
      { name: "B-Realm", spell: null, at_seconds: 9 },
      { name: "", at_seconds: 9 },
    ],
  };

  it("takes a killer's class from the same match's opponents, never a guess", () => {
    const got = summaryOf(row, new Map([["c", { name: "Me", realm: "Realm" }]]));
    expect(got?.deaths).toEqual([
      { at_s: 4, killer: "A-Realm", class: "ROGUE", spell: "Ambush" },
      { at_s: 9, killer: "B-Realm", class: null, spell: null },
    ]);
  });
});

describe("creatures", () => {
  const seg = (targets: string[], seconds: number, damage: number): SegmentView => ({
    index: 1, day: "", clock: "", startS: null, endS: null, seconds, casts: 1, damage, castsPerMinute: null, dps: null, targets,
  });

  it("adds up whole segments by the one name each lists, and leaves those listing several out", () => {
    const view: SegmentsView = {
      file: null,
      gap: null,
      missing: 0,
      segments: [seg(["Bat"], 10, 100), seg(["Bat"], 10, 300), seg(["Rat"], 10, 50), seg(["Bat", "Rat"], 10, 9)],
    };
    const got = creatures(view);
    expect(got.mixed).toBe(1);
    expect(got.rows.map((r) => [r.name, r.segments, r.dps])).toEqual([["Rat", 1, 5], ["Bat", 2, 20]]);
  });
});
