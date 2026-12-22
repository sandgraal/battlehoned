import { beforeEach, describe, expect, it, vi } from "vitest";

import equipment from "../../fixtures/blizzard/equipment.json";
import media from "../../fixtures/blizzard/character-media.json";
import profile from "../../fixtures/blizzard/profile.json";

// A best-item file that is missing or unreadable is "no lists right now",
// never an error page (M26-31 review). The missing file is simulated: a
// mocked readFileSync refuses one generated file (a boundary case); every
// other file read is the real generated one.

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

async function fresh() {
  vi.resetModules();
  const blizzard = await import("@/lib/blizzard");
  const lr = await import("@/lib/lookupReadiness");
  const tb = await import("@/lib/twinkbrackets");
  const view = blizzard.lookupView(
    { region: "us", first: "Sandgraal", second: "Rizzen" },
    { profile, equipment, media },
    "2026-12-14T12:00:00.000Z",
  );
  return { lr, tb, view };
}

describe("a best-item file that cannot be read degrades to no lists right now", () => {
  beforeEach(() => {
    drop = null;
  });

  it("positive control: every file present gives a ready view", async () => {
    const { lr, view } = await fresh();
    expect(lr.lookupReadiness(view, lr.parseBracket("29")).status).toBe("ready");
  });

  for (const file of ["WARLOCK.affliction.29.json", "WARLOCK.affliction.scores.json", "items.json", "index.json"]) {
    it(`${file} missing gives a missing answer in words, not a throw`, async () => {
      const { lr, view } = await fresh();
      drop = file;
      let r: ReturnType<typeof lr.lookupReadiness> | undefined;
      expect(() => {
        r = lr.lookupReadiness(view, lr.parseBracket("29"));
      }).not.toThrow();
      expect(r?.status).toBe("missing");
      if (r?.status === "missing") expect(r.reason).toContain("no best-item lists right now");
    });
  }

  it("a missing index gives no bracket, not a throw", async () => {
    const { lr } = await fresh();
    drop = "index.json";
    expect(lr.parseBracket("29")).toBeNull();
  });

  it("the character page's brackets are empty, not a throw, so char gear is not marked unreadable", async () => {
    const { tb } = await fresh();
    drop = "WARLOCK.affliction.19.json";
    const gear = {
      identity: { class_id: 9, race_id: 5 },
      level: 30,
      first_name: "Sandgraal",
      slots: [{ slot: 8, item_id: 2578, name: "Spidersilk Boots", slot_name: "Feet", bonus_ids: [] }],
    } as never;
    expect(() => tb.tableBrackets(gear)).not.toThrow();
    expect(tb.tableBrackets(gear)).toEqual({});
  });
});
