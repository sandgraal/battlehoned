import { describe, expect, it } from "vitest";

import gear from "../../fixtures/reports/char-gear.json";
import { getCharacterReports, getPlayerReports, type StoreClient, type StoreDeps } from "@/lib/reportstore";

const DEMO = { env: {} };
const ID = "11111111-2222-3333-4444-555555555555";
const ENV = { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" };

type Tables = Record<string, Record<string, unknown>[]>;

/** A stand-in that filters like the database; `log` records what was asked. */
function client(tables: Tables, log: string[] = [], authError: unknown = null): StoreClient {
  const query = (table: string, rows: Record<string, unknown>[]): ReturnType<ReturnType<StoreClient["from"]>["select"]> => ({
    eq: (column, value) => {
      log.push(`${table}.eq ${column}`);
      return query(table, rows.filter((r) => r[column] === value));
    },
    in: (column, values) => {
      log.push(`${table}.in ${column}`);
      return query(table, rows.filter((r) => values.includes(r[column] as string)));
    },
    then: (done, failed) => Promise.resolve({ data: rows, error: null }).then(done, failed),
  });
  return {
    auth: { getUser: () => Promise.resolve({ error: authError }) },
    from: (table) => ({ select: () => query(table, tables[table] ?? []) }),
  };
}

function deps<K extends Parameters<typeof getPlayerReports>[0][number]>(db: StoreClient): StoreDeps<K> {
  return { env: ENV, accessToken: () => Promise.resolve("aaaaaaaa.bbbb.cccc"), client: () => db };
}

const row = (kind: string, body: unknown, synced_at = "2026-12-14T12:00:00Z") => ({
  character_id: ID,
  kind,
  body,
  synced_at,
});

describe("demo mode", () => {
  it("loads a good report, a missing one and an unreadable one", async () => {
    const full = await getCharacterReports("sandgraal-rizzen", ["char gear", "doctor", "char pvp"], DEMO);
    expect(full.kind).toBe("ok");
    if (full.kind !== "ok") return;
    expect(full.reports["char gear"].report).not.toBeNull();
    expect(full.reports["char gear"].synced_at).not.toBeNull();
    // Not one of the character page's kinds: from fixtures/reports/.
    expect(full.reports.doctor.report).not.toBeNull();

    const first = await getCharacterReports("sandgraal-rizzen-first-sync", ["char spells", "doctor"], DEMO);
    expect(first.kind === "ok" && first.reports["char spells"]).toEqual({ report: null, synced_at: null, unreadable: false });
    expect(first.kind === "ok" && first.reports.doctor.synced_at).toBeNull();

    const damaged = await getCharacterReports("constructed-damaged", ["char gear"], DEMO);
    expect(damaged.kind === "ok" && damaged.reports["char gear"].unreadable).toBe(true);
    expect(damaged.kind === "ok" && damaged.reports["char gear"].report).toBeNull();
  });

  it("knows no other character, and gives the player's reports", async () => {
    expect(await getCharacterReports("nobody", ["char gear"], DEMO)).toEqual({ kind: "not-found" });
    const all = await getPlayerReports(["snap list", "market history"], DEMO);
    expect(all.kind === "ok" && all.reports["snap list"].report).not.toBeNull();
    expect(all.kind === "ok" && all.reports["market history"].report).not.toBeNull();
  });
});

describe("with a database", () => {
  const tables: Tables = {
    characters: [{ id: ID }],
    reports: [
      row("char gear", gear.body),
      row("char gear", { old: true }, "2026-12-01T00:00:00Z"),
      row("char spells", { spells: "not a list" }),
      row("doctor", "not an object"),
    ],
  };

  it("returns the newest good report, a missing one and the unreadable ones", async () => {
    const log: string[] = [];
    const kinds = ["char gear", "char spells", "doctor", "char pvp"] as const;
    const got = await getCharacterReports(ID, kinds, deps(client(tables, log)));
    expect(got.kind).toBe("ok");
    if (got.kind !== "ok") return;
    expect(got.reports["char gear"]).toEqual({ report: gear.body, synced_at: "2026-12-14T12:00:00Z", unreadable: false });
    expect(got.reports["char spells"]).toMatchObject({ report: null, unreadable: true });
    expect(got.reports.doctor).toMatchObject({ report: null, unreadable: true });
    expect(got.reports["char pvp"]).toEqual({ report: null, synced_at: null, unreadable: false });
    expect(log).toContain("reports.eq character_id");
  });

  it("takes a kind's own check", async () => {
    const got = await getPlayerReports(["char gear"], { ...deps(client(tables)), checks: { "char gear": () => false } });
    expect(got.kind === "ok" && got.reports["char gear"].unreadable).toBe(true);
  });

  it("says signed out with no session, and not found for a character that is not the player's", async () => {
    const signedOut = { env: ENV, accessToken: () => Promise.resolve(undefined), client: () => client(tables) };
    expect(await getCharacterReports(ID, ["char gear"], signedOut)).toEqual({ kind: "signed-out" });
    expect(await getPlayerReports(["doctor"], deps(client(tables, [], new Error("expired"))))).toEqual({
      kind: "signed-out",
    });
    expect(await getCharacterReports(ID, ["char gear"], deps(client({ reports: tables.reports ?? [] })))).toEqual({
      kind: "not-found",
    });
    expect(await getCharacterReports("sandgraal-rizzen", ["char gear"], deps(client(tables)))).toEqual({ kind: "not-found" });
  });
});
