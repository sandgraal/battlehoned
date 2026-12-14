import { describe, expect, it, vi } from "vitest";

import damagedRow from "../../fixtures/character/damaged/char-gear.json";
import gearRow from "../../fixtures/character/level-30/char-gear.json";
import m11Gear from "../../fixtures/reports/char-gear.json";
import m11History from "../../fixtures/reports/char-history.json";
import m11Simc from "../../fixtures/reports/char-simc.json";
import m11Spells from "../../fixtures/reports/char-spells.json";
import m11Talents from "../../fixtures/reports/talents-char.json";
import { REPORT_KINDS, REPORT_SCHEMA_VERSIONS } from "@/generated/reports";
import {
  collectReports,
  demoCharacter,
  demoCharacterIds,
  getCharacter,
  isCharacterId,
  readCharacterReports,
  type ReportsClient,
} from "@/lib/characters";
import { isPageKind, PAGE_KINDS, readReport } from "@/lib/reports";

// No request leaves the test: the Supabase client is a stand-in (ADR-0012).

const UUID = "0b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a";
const gearBody: unknown = gearRow.body;

function fakeClient(result: { data: unknown[] | null; error: { message: string } | null }) {
  const eq = vi.fn(() => Promise.resolve(result));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  return { client: { from } as unknown as ReportsClient, from, select, eq };
}

describe("the kinds", () => {
  it("are M26-11's, as the command is typed, but char twink, which it does not sync yet", () => {
    for (const kind of PAGE_KINDS) {
      if (kind === "char twink") continue;
      expect(REPORT_KINDS as readonly string[]).toContain(kind);
    }
    expect(isPageKind("char gear")).toBe(true);
    expect(isPageKind("char-gear")).toBe(false);
  });
});

describe("report shapes", () => {
  it("accepts every M26-11 fixture row's body as its kind", () => {
    for (const row of [m11Gear, m11History, m11Simc, m11Spells, m11Talents]) {
      expect(isPageKind(row.kind)).toBe(true);
      if (!isPageKind(row.kind)) continue;
      expect(readReport(row.kind, row.body), row.kind).not.toBeNull();
      expect(row.schema_version).toBe(REPORT_SCHEMA_VERSIONS[row.kind as keyof typeof REPORT_SCHEMA_VERSIONS]);
    }
  });

  it("refuses a body missing a field the mappers read", () => {
    expect(readReport("char gear", gearBody)).not.toBeNull();
    expect(readReport("char spells", gearBody)).toBeNull();
    expect(readReport("char gear", null)).toBeNull();
    expect(readReport("char gear", [])).toBeNull();
    const body = gearRow.body as Record<string, unknown>;
    for (const key of ["slots", "item_icons", "item_links", "saved_links", "links", "talents", "purist", "dressing"]) {
      const partial = Object.fromEntries(Object.entries(body).filter(([k]) => k !== key));
      expect(readReport("char gear", partial), key).toBeNull();
    }
    expect(readReport("char gear", { ...body, slots: "nope" })).toBeNull();
    expect(readReport("char gear", damagedRow.body)).toBeNull();
  });
});

describe("collecting report rows", () => {
  it("keeps the newest row of each kind the page reads", () => {
    const { reports, unreadable } = collectReports([
      { kind: "char gear", synced_at: "2026-12-01T02:00:00Z", schema_version: "1a85474e845bc5a7", body: gearBody },
      { kind: "char gear", synced_at: "2026-11-01T02:00:00Z", schema_version: "1a85474e845bc5a7", body: {} },
      { kind: "binds list", synced_at: "2026-12-01T02:00:00Z", body: {} },
      { kind: "char-gear", synced_at: "2026-12-02T02:00:00Z", body: gearBody },
      { kind: "char simc", synced_at: "not a date", body: {} },
      null,
    ]);
    expect(Object.keys(reports)).toEqual(["char gear"]);
    expect(reports["char gear"]?.synced_at).toBe("2026-12-01T02:00:00Z");
    expect(reports["char gear"]?.schema_version).toBe("1a85474e845bc5a7");
    expect(unreadable).toEqual([]);
  });

  it("lists a body of the wrong shape as unreadable, never draws it", () => {
    const { reports, unreadable } = collectReports([
      { kind: "char history", synced_at: "2026-12-01T02:00:00Z", body: { character: "x" } },
    ]);
    expect(reports["char history"]).toBeUndefined();
    expect(unreadable).toEqual(["char history"]);
  });
});

describe("the demo characters", () => {
  it("has the level 30 save with every kind, and M26-11's rows without char twink", () => {
    expect(demoCharacterIds()).toContain("sandgraal-rizzen");
    const full = demoCharacter("sandgraal-rizzen");
    if (full.kind !== "ok") throw new Error("expected ok");
    expect(Object.keys(full.reports).sort()).toEqual([...PAGE_KINDS].sort());
    expect(full.unreadable).toEqual([]);
    const m11 = demoCharacter("sandgraal-rizzen-13");
    if (m11.kind !== "ok") throw new Error("expected ok");
    expect(Object.keys(m11.reports).sort()).toEqual(PAGE_KINDS.filter((k) => k !== "char twink").sort());
    expect(m11.unreadable).toEqual([]);
    const first = demoCharacter("sandgraal-rizzen-first-sync");
    if (first.kind !== "ok") throw new Error("expected ok");
    expect(Object.keys(first.reports)).toEqual(["char gear"]);
  });

  it("marks the damaged one's gear unreadable", () => {
    const damaged = demoCharacter("constructed-damaged");
    if (damaged.kind !== "ok") throw new Error("expected ok");
    expect(damaged.unreadable).toEqual(["char gear"]);
    expect(Object.keys(damaged.reports)).toEqual(["char simc"]);
  });

  it("is not found for any other id", () => {
    expect(demoCharacter("someone-else").kind).toBe("not-found");
  });
});

describe("the Supabase read", () => {
  it("reads the reports table for one character, with the player's session", async () => {
    const { client, from, select, eq } = fakeClient({
      data: [{ kind: "char gear", synced_at: "2026-12-01T02:00:00Z", schema_version: "1a85474e845bc5a7", body: gearBody }],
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
