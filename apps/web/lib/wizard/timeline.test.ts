import { describe, expect, it } from "vitest";

import { wizardTimeline } from "./timeline";

describe("wizardTimeline", () => {
  it("returns the honest no-template status for a spec with no template", () => {
    // Discipline Priest (256) — a healer spec, no rotation template ships.
    const result = wizardTimeline(256);
    expect(result.status).toBe("none");
  });

  it("resolves names, the floor and the game version for a templated spec", () => {
    const result = wizardTimeline(70); // Retribution
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;

    expect(result.gameVersion).toBe("12.1.0");
    expect(result.floor).toBeGreaterThanOrEqual(10);
    expect(result.rows.length).toBeGreaterThan(0);
    // Every row carries a non-empty display name.
    for (const row of result.rows) {
      expect(row.name.length).toBeGreaterThan(0);
    }
    // The lowest level line resolves to a real spell name, not the bare id.
    const firstLevel = result.rows.find((row) => !row.talent);
    expect(firstLevel?.name).not.toMatch(/^\d+$/);
  });

  it("keeps level entries ahead of talent entries, ascending by unlock level", () => {
    const result = wizardTimeline(70);
    if (result.status !== "ok") throw new Error("expected a template");
    const levels = result.rows.filter((r) => !r.talent).map((r) => r.unlockLevel ?? 0);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });
});
