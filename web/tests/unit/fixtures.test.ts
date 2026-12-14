import { describe, expect, it } from "vitest";

import raw from "../../fixtures/matches.json";
import { parseMatchSummary, ShapeError } from "@/lib/validate";

describe("demo fixtures", () => {
  it("every entry has the match summary shape", () => {
    expect(Array.isArray(raw)).toBe(true);
    for (const [i, m] of (raw as unknown[]).entries()) {
      expect(() => parseMatchSummary(m, `matches[${i}]`)).not.toThrow();
    }
  });

  it("ids are unique", () => {
    const ids = (raw as { match_id: string }[]).map((m) => m.match_id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("each summary's figures agree with its own lists", () => {
    for (const m of (raw as unknown[]).map((x) => parseMatchSummary(x))) {
      expect(m.stats.deaths).toBe(m.killed_by.length);
      expect(m.stats.killing_blows).toBe(m.opponents.reduce((n, o) => n + o.kills, 0));
      expect(m.classes.reduce((n, c) => n + c.deaths, 0)).toBe(m.stats.deaths);
    }
  });

  it("a malformed summary is rejected, not guessed at", () => {
    expect(() => parseMatchSummary({ schema_version: 2 })).toThrow(ShapeError);
    const first = (raw as unknown[])[0] as Record<string, unknown>;
    expect(() => parseMatchSummary({ ...first, status: "done" })).toThrow(ShapeError);
    expect(() => parseMatchSummary({ ...first, duration_s: -1 })).toThrow(ShapeError);
  });
});
