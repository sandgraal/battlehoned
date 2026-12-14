import { describe, expect, it, vi } from "vitest";

import gearRaw from "../../fixtures/reports/char-gear.json";
import {
  collectReports,
  demoCharacter,
  demoCharacterIds,
  getCharacter,
  isCharacterId,
  readCharacterReports,
  type ReportsClient,
} from "@/lib/characters";
import { readReport, REPORT_KINDS } from "@/lib/reports";

// No request leaves the test: the Supabase client is a stand-in (ADR-0012).

const UUID = "0b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a";

function fakeClient(result: { data: unknown[] | null; error: { message: string } | null }) {
  const eq = vi.fn(() => Promise.resolve(result));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  return { client: { from } as unknown as ReportsClient, from, select, eq };
}

describe("report shapes", () => {
  it("accepts each fixture as its kind and refuses the wrong shape", () => {
    expect(readReport("char-gear", gearRaw)).not.toBeNull();
    expect(readReport("char-spells", gearRaw)).toBeNull();
    expect(readReport("char-gear", null)).toBeNull();
    expect(readReport("char-gear", [])).toBeNull();
    expect(readReport("char-gear", { ...gearRaw, slots: "nope" })).toBeNull();
  });
});

describe("collecting report rows", () => {
  it("keeps the newest row of each kind the page reads", () => {
    const { reports, unreadable } = collectReports([
      { kind: "char-gear", synced_at: "2026-12-01T02:00:00Z", schema_version: 1, body: gearRaw },
      { kind: "char-gear", synced_at: "2026-11-01T02:00:00Z", schema_version: 1, body: {} },
      { kind: "binds-list", synced_at: "2026-12-01T02:00:00Z", body: {} },
      { kind: "char-simc", synced_at: "not a date", body: {} },
      null,
    ]);
    expect(Object.keys(reports)).toEqual(["char-gear"]);
    expect(reports["char-gear"]?.synced_at).toBe("2026-12-01T02:00:00Z");
    expect(unreadable).toEqual([]);
  });

  it("lists a body of the wrong shape as unreadable, never draws it", () => {
    const { reports, unreadable } = collectReports([
      { kind: "char-history", synced_at: "2026-12-01T02:00:00Z", body: { character: "x" } },
    ]);
    expect(reports["char-history"]).toBeUndefined();
    expect(unreadable).toEqual(["char-history"]);
  });
});

describe("the demo characters", () => {
  it("has one with every report and one with only its gear", () => {
    expect(demoCharacterIds()).toEqual(["sandgraal-rizzen", "sandgraal-rizzen-first-sync"]);
    const full = demoCharacter("sandgraal-rizzen");
    expect(full.kind).toBe("ok");
    if (full.kind !== "ok") return;
    expect(Object.keys(full.reports).sort()).toEqual([...REPORT_KINDS].sort());
    expect(full.unreadable).toEqual([]);
    const first = demoCharacter("sandgraal-rizzen-first-sync");
    if (first.kind !== "ok") throw new Error("expected ok");
    expect(Object.keys(first.reports)).toEqual(["char-gear"]);
  });

  it("is not found for any other id", () => {
    expect(demoCharacter("someone-else").kind).toBe("not-found");
  });
});

describe("the Supabase read", () => {
  it("reads the reports table for one character, with the player's session", async () => {
    const { client, from, select, eq } = fakeClient({
      data: [{ kind: "char-gear", synced_at: "2026-12-01T02:00:00Z", schema_version: 1, body: gearRaw }],
      error: null,
    });
    const result = await readCharacterReports(client, UUID);
    expect(from).toHaveBeenCalledWith("reports");
    expect(select).toHaveBeenCalledWith("kind, schema_version, body, synced_at");
    expect(eq).toHaveBeenCalledWith("character_id", UUID);
    expect(result.kind).toBe("ok");
  });

  it("is not found when row-level security returns nothing", async () => {
    const { client } = fakeClient({ data: [], error: null });
    expect((await readCharacterReports(client, UUID)).kind).toBe("not-found");
  });

  it("never sends an id that is not a UUID", async () => {
    const { client, from } = fakeClient({ data: [], error: null });
    for (const bad of ["sandgraal-rizzen", "", "1; drop table reports"]) {
      expect((await readCharacterReports(client, bad)).kind).toBe("not-found");
    }
    expect(from).not.toHaveBeenCalled();
  });

  it("throws on a database error rather than showing nothing", async () => {
    const { client } = fakeClient({ data: null, error: { message: "boom" } });
    await expect(readCharacterReports(client, UUID)).rejects.toThrow("reports: boom");
  });
});

describe("getCharacter", () => {
  it("renders the demo only without Supabase", async () => {
    expect((await getCharacter("sandgraal-rizzen", {})).kind).toBe("ok");
  });

  it("reads nothing private without a session when Supabase is configured", async () => {
    const env = {
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_constructed",
    };
    expect((await getCharacter("sandgraal-rizzen", env)).kind).toBe("signed-out");
    expect((await getCharacter(UUID, env)).kind).toBe("signed-out");
  });

  it("refuses an id of the wrong shape", async () => {
    expect(isCharacterId("../etc")).toBe(false);
    expect((await getCharacter("../etc", {})).kind).toBe("not-found");
  });
});
