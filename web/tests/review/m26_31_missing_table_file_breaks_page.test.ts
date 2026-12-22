// Probe from review of m26/31-readiness-every-class; reproduces a missing twink-best file throwing out of the page render instead of degrading to "no lists".
// Run: npx vitest run --config tests/review/m26_31_probe.config.ts
// The missing file is simulated (a mocked readFileSync), a boundary case; the files read are the generated ones.
import { describe, expect, it, vi, beforeEach } from "vitest";

let drop: string | null = null;
vi.mock("node:fs", async (orig) => {
  const real = await orig<typeof import("node:fs")>();
  const readFileSync = (p: string, ...rest: unknown[]) => {
    if (drop !== null && p.includes("twink-best") && p.endsWith(drop)) {
      const e = new Error(`ENOENT: no such file or directory, open '${p}'`) as NodeJS.ErrnoException;
      e.code = "ENOENT";
      throw e;
    }
    return (real.readFileSync as (...a: unknown[]) => unknown)(p, ...rest);
  };
  return { ...real, default: { ...real, readFileSync }, readFileSync };
});
vi.mock("server-only", () => ({}));

import equipment from "../../fixtures/blizzard/equipment.json";
import profile from "../../fixtures/blizzard/profile.json";

async function fresh() {
  vi.resetModules();
  const blizzard = await import("@/lib/blizzard");
  const lr = await import("@/lib/lookupReadiness");
  const view = blizzard.lookupView({ region: "us", first: "Sandgraal", second: "Rizzen" } as never, { profile, equipment, media: null }, "2026-12-14T12:00:00.000Z");
  return { lr, view };
}

describe("a missing best-item file degrades to no lists (M26-31 spec)", () => {
  beforeEach(() => {
    drop = null;
  });
  it("positive control: every file present gives a ready view", async () => {
    const { lr, view } = await fresh();
    expect(lr.lookupReadiness(view, lr.parseBracket("29")).status).toBe("ready");
  });
  it("a missing bracket file gives 'missing', not a throw", async () => {
    const { lr, view } = await fresh();
    drop = "WARLOCK.affliction.29.json";
    expect(() => lr.lookupReadiness(view, 29)).not.toThrow();
  });
  it("a missing index gives no bracket, not a throw", async () => {
    const { lr } = await fresh();
    drop = "index.json";
    expect(() => lr.parseBracket("29")).not.toThrow();
  });
});
