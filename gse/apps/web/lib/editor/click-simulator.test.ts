import { describe, expect, it } from "vitest";

import type { Sequence, Version } from "@gse/core";

import { buildClickSimulation, DEFAULT_CLICK_RATE_MS } from "./click-simulator";

/** A sequence whose version `1` holds `version`. */
function seqWith(version: Version): Sequence {
  return { MetaData: {}, Versions: { 1: version } };
}

/** A priority version of `/cast <id>` lines, one Action per id. */
const castVersion = (...ids: number[]): Version => ({
  Label: "Default",
  Actions: ids.map((id) => ({ Type: "Action" as const, type: "spell" as const, spell: id })),
});

describe("buildClickSimulation", () => {
  it("reports empty for a version with no blocks", () => {
    const sim = buildClickSimulation(seqWith({ Label: "Default", Actions: [] }), 1, {
      level: 80,
      clickRateMs: DEFAULT_CLICK_RATE_MS,
    });
    expect(sim.status).toBe("empty");
  });

  it("reports empty for a version key that does not exist", () => {
    const sim = buildClickSimulation(seqWith(castVersion(100, 200)), 5, {
      level: 80,
      clickRateMs: DEFAULT_CLICK_RATE_MS,
    });
    expect(sim.status).toBe("empty");
  });

  it("walks one full cycle: a click per compiled step, its attempted lines in order", () => {
    // A plain (sequential) three-line version compiles to one step per line.
    const sim = buildClickSimulation(seqWith(castVersion(100, 200, 300)), 1, {
      level: 80,
      clickRateMs: DEFAULT_CLICK_RATE_MS,
    });
    expect(sim.status).toBe("ready");
    if (sim.status !== "ready") return;
    expect(sim.stepCount).toBe(3);
    expect(sim.result.clicks).toHaveLength(3);
    // Each click fires its step: click N is step N, one attempted line.
    expect(sim.result.clicks.map((c) => [c.click, c.step])).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
    ]);
    expect(sim.result.clicks[0]!.attempted).toEqual(["/cast 100"]);
    expect(sim.result.clicks[2]!.attempted).toEqual(["/cast 300"]);
  });

  it("grades a /cast of an unknown spell as dormant and a known one as active", () => {
    const known = new Set<number>([100]); // 100 known at the level, 900 not
    const sim = buildClickSimulation(seqWith(castVersion(100, 900)), 1, {
      level: 20,
      clickRateMs: DEFAULT_CLICK_RATE_MS,
      knownSpells: known,
    });
    expect(sim.status).toBe("ready");
    if (sim.status !== "ready") return;
    const allDormant = sim.result.clicks.flatMap((c) => c.dormant);
    const allAttempted = sim.result.clicks.flatMap((c) => c.attempted);
    expect(allAttempted).toContain("/cast 100");
    expect(allAttempted).toContain("/cast 900");
    expect(allDormant).toContain("/cast 900");
    expect(allDormant).not.toContain("/cast 100");
  });

  it("grades nothing dormant when knownSpells is absent", () => {
    const sim = buildClickSimulation(seqWith(castVersion(100, 900)), 1, {
      level: 20,
      clickRateMs: DEFAULT_CLICK_RATE_MS,
    });
    expect(sim.status).toBe("ready");
    if (sim.status !== "ready") return;
    expect(sim.result.clicks.flatMap((c) => c.dormant)).toEqual([]);
  });

  it("always carries a non-empty, honest notModelled disclosure", () => {
    const sim = buildClickSimulation(seqWith(castVersion(100)), 1, {
      level: 80,
      clickRateMs: DEFAULT_CLICK_RATE_MS,
    });
    expect(sim.status).toBe("ready");
    if (sim.status !== "ready") return;
    expect(sim.result.notModelled.length).toBeGreaterThan(0);
    const joined = sim.result.notModelled.join(" ").toLowerCase();
    for (const topic of ["cooldown", "buff", "health", "resource", "enemy count"]) {
      expect(joined).toContain(topic);
    }
  });

  it("expands a Pause into more blank clicks at a faster click rate", () => {
    // A Pause of 1000 ms is ceil(1000/rate) blank clicks: 4 at 250, 10 at 100.
    const pauseVersion: Version = {
      Label: "Default",
      Actions: [{ Type: "Pause", MS: 1000 }],
    };
    const slow = buildClickSimulation(seqWith(pauseVersion), 1, { level: 80, clickRateMs: 250 });
    const fast = buildClickSimulation(seqWith(pauseVersion), 1, { level: 80, clickRateMs: 100 });
    if (slow.status !== "ready" || fast.status !== "ready") throw new Error("expected ready");
    expect(fast.stepCount).toBeGreaterThan(slow.stepCount);
    // Every Pause click is a blank click: no attempted lines.
    expect(slow.result.clicks.every((c) => c.attempted.length === 0)).toBe(true);
  });
});
