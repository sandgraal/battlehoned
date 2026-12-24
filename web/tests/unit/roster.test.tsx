import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import history30 from "../../fixtures/character/level-30/char-history.json";
import gear from "../../fixtures/reports/char-gear.json";
import { Roster } from "@/components/roster/Roster";
import { timelineView } from "@/lib/character";
import { getRoster, type RosterClient, type RosterDeps } from "@/lib/roster";
import type { CharHistoryReport } from "@/generated/reports";

const ENV = { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" };
const MINE = "11111111-2222-3333-4444-555555555555";
const ME = "player-me";

type Tables = Record<string, Record<string, unknown>[]>;

/** A stand-in that filters like the database under row-level security: only `ME`'s rows exist for it. */
function client(tables: Tables, log: string[] = [], failing: string[] = [], authError: unknown = null): RosterClient {
  const query = (table: string, rows: Record<string, unknown>[]): ReturnType<ReturnType<RosterClient["from"]>["select"]> => ({
    eq: (column, value) => {
      log.push(`${table}.eq ${column}`);
      return query(table, rows.filter((r) => r[column] === value));
    },
    in: (column, values) => {
      log.push(`${table}.in ${column}`);
      return query(table, rows.filter((r) => values.includes(r[column] as string)));
    },
    then: (done, failed) =>
      Promise.resolve(
        failing.includes(table) ? { data: null, error: { message: "no" } } : { data: rows, error: null },
      ).then(done, failed),
  });
  return {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: ME } }, error: authError }) },
    from: (table) => ({
      select: () => query(table, (tables[table] ?? []).filter((r) => (r.player_id ?? ME) === ME)),
    }),
  };
}

const deps = (db: RosterClient): RosterDeps => ({
  env: ENV,
  accessToken: () => Promise.resolve("aaaaaaaa.bbbb.cccc"),
  client: () => db,
});

const report = (kind: string, body: unknown, synced_at = "2026-12-14T12:00:00Z") => ({
  character_id: MINE,
  kind,
  body,
  synced_at,
});

const TABLES: Tables = {
  characters: [
    { id: MINE, player_id: ME, name: "Mine-Own", realm: "PvP", region: "us", level: 12, class_name: "WARLOCK", snapshot_at: null },
    { id: "other", player_id: "them", name: "Their-Own", realm: "PvP", region: "us", level: 60, class_name: "MAGE" },
  ],
  bnet_listed: [
    { player_id: ME, region: "us", name: "mine-own" },
    { player_id: ME, region: "eu", name: "Waiting-One" },
    { player_id: "them", region: "us", name: "Their-Waiting" },
  ],
  reports: [report("char gear", gear.body), report("char history", history30.body, "2026-12-13T12:00:00Z")],
};

describe("demo", () => {
  it("cards the two saves and the constructed listing", async () => {
    const got = await getRoster({ env: {} });
    expect(got.kind).toBe("ok");
    if (got.kind !== "ok") return;
    expect(got.synced.map((c) => [c.name, c.level, c.itemLevel])).toEqual([
      ["Sandgraal", 30, "28.1"],
      ["Sandgraal", 13, "8.2"],
    ]);
    expect(got.synced[0]).toMatchObject({ cls: { name: "Warlock" }, race: { name: "Undead" }, spec: { name: "Affliction" } });
    expect(got.synced[1]?.gains).toEqual({ kind: "first" });
    expect(got.listed?.map((c) => c.name)).toEqual([
      "Constructed Example",
      "Frostbolt Demo",
      "Plain Gearless",
      "Tiny Newcomer",
      "Busy Example",
    ]);
  });

  it("gains match char history", async () => {
    const got = await getRoster({ env: {} });
    if (got.kind !== "ok") throw new Error("no roster");
    const view = timelineView(history30.body as unknown as CharHistoryReport);
    const gains = got.synced[0]?.gains;
    expect(gains).toMatchObject({
      kind: "since",
      since: view.points.at(-2)?.savedAt,
      levelFrom: view.points.at(-2)?.level,
      levelTo: view.levelTo,
      itemLevelTo: view.itemLevelTo,
      gearChanges: view.entries[0]?.changes.filter((c) => c.kind === "gear").length,
    });
    if (gains?.kind === "since") expect((gains.levelTo ?? 0) - (gains.levelFrom ?? 0)).toBe(view.entries[0]?.levelGain);
  });
});

describe("with a database", () => {
  it("cards the player's own characters and the listed ones not synced", async () => {
    const log: string[] = [];
    const got = await getRoster(deps(client(TABLES, log)));
    expect(got.kind).toBe("ok");
    if (got.kind !== "ok") return;
    expect(got.synced).toHaveLength(1);
    expect(got.synced[0]).toMatchObject({ id: MINE, name: "Mine Own", level: 13, itemLevel: "8.2", syncedAt: "2026-12-14T12:00:00Z" });
    expect(got.synced[0]?.gains).toMatchObject({ kind: "since", levelTo: 30 });
    expect(got.listed).toEqual([{ region: "eu", name: "Waiting One" }]);
    expect(log).toEqual(expect.arrayContaining(["characters.eq player_id", "bnet_listed.eq player_id", "reports.in character_id"]));
    const html = renderToStaticMarkup(<Roster result={got} />);
    expect(html).not.toContain("Their");
    // A computer has sent a character, so no setup prompt.
    expect(html).not.toContain('href="/me#setup"');
  });

  it("cards a character with no reports from its row, and says a report it cannot read", async () => {
    const bare = await getRoster(deps(client({ characters: TABLES.characters ?? [] })));
    expect(bare.kind === "ok" && bare.synced[0]).toMatchObject({ level: 12, cls: { name: "Warlock" }, itemLevel: null, gains: null, syncedAt: null });
    const bad = await getRoster(deps(client({ ...TABLES, reports: [report("char gear", { slots: "no" })] })));
    expect(bad.kind === "ok" && bad.synced[0]?.unreadable).toBe(true);
  });

  it("keeps the cards when the listing cannot be read", async () => {
    const got = await getRoster(deps(client(TABLES, [], ["bnet_listed"])));
    expect(got.kind === "ok" && got.listed).toBeNull();
    expect(got.kind === "ok" && got.synced).toHaveLength(1);
  });

  it("reads nothing for a signed-out visitor", async () => {
    for (const d of [
      { env: ENV, accessToken: () => Promise.resolve(undefined), client: () => client(TABLES) },
      deps(client(TABLES, [], [], new Error("expired"))),
    ]) {
      const got = await getRoster(d);
      expect(got).toEqual({ kind: "signed-out" });
      const html = renderToStaticMarkup(<Roster result={got} />);
      expect(html).not.toContain("Mine");
      expect(html).not.toContain("Their");
    }
  });
});
