import { describe, expect, it } from "vitest";

import logRow from "../../fixtures/reports/log-practice.json";
import recapRow from "../../fixtures/reports/live-recap.json";
import { latestCharacterRows, liveFeed, type FeedClient } from "@/app/live/data";
import { castsIn, recapView } from "@/components/live/feed";
import type { LiveRecapReport, PracticeReport } from "@/generated/reports";

const AT = "2026-12-14T12:00:00Z";
const practice = { report: logRow.body as unknown as PracticeReport, synced_at: AT, unreadable: false };
/** 02:16:35 at -4, the fixture segment's start. */
const T0 = Date.UTC(2026, 3, 1, 6, 16, 35) / 1000;

/** Constructed: the captured logs show no match, so one is made around the segment. */
const match = {
  log: "WoWCombatLog-040126_021630.txt",
  zone: "Warsong Gulch",
  start: T0 - 20,
  end: T0 + 300,
  over: false,
  result: null,
  killing_blows: 2,
  deaths: 1,
  logged: 40,
  unknown_map: false,
  opponents: [{ name: "Demofoe", realm: "Demo Realm", hits: 3, killed_by_you: true, killed_you: false }],
};
const body = { ...recapRow.body, match };

describe("what you cast in the match", () => {
  const who = "1/Sandgraal-Rizzen";

  it("is the segments of that log in the match's time", () => {
    expect(castsIn(practice, match, who)).toMatchObject({ kind: "ok", casts: 6, damage: 180 });
  });

  it("says why when there is none", () => {
    expect(castsIn({ report: null, synced_at: null, unreadable: false }, match, who).kind).toBe("not-synced");
    expect(castsIn({ ...practice, unreadable: true }, match, who).kind).toBe("unreadable");
    expect(castsIn(practice, { ...match, log: "WoWCombatLog-other.txt" }, who).kind).toBe("other-log");
    expect(castsIn(practice, match, "1/Other-Rizzen").kind).toBe("other-log");
    expect(castsIn(practice, { ...match, start: T0 + 900, end: T0 + 990 }, who).kind).toBe("none");
    expect(castsIn(practice, { ...match, start: null }, who).kind).toBe("no-times");
  });

  it("marks a match whose end the log does not show as provisional", () => {
    const view = recapView(
      { report: body as unknown as LiveRecapReport, synced_at: AT, unreadable: false },
      practice,
    );
    expect(view).toMatchObject({ kind: "ok", match: { provisional: true, zone: "Warsong Gulch", deaths: 1 } });
  });
});

function client(tables: Record<string, unknown[]>, signedIn = true): FeedClient {
  return {
    auth: { getUser: () => Promise.resolve({ error: signedIn ? null : new Error("no") }) },
    from(table) {
      const answer = { data: tables[table] ?? [], error: null };
      const query = Object.assign(Promise.resolve(answer), {
        in: () => query,
        order: () => query,
        limit: () => query,
      });
      return { select: () => query };
    },
  };
}

const env = { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" };

const row = {
  id: "11111111-1111-4111-8111-111111111111",
  match_id: "m1",
  map_name: "Arathi Basin",
  bracket: "20-29",
  started_at: "2026-12-14T11:00:00Z",
  duration_seconds: 600,
  result: "unknown",
  status: "provisional",
  damage: 1000,
  healing: 0,
  killing_blows: 1,
  deaths: 2,
};

describe("the live feed", () => {
  it("in demo mode has the provisional demo match and the fixture's recap", async () => {
    const got = await liveFeed({ env: {} });
    expect(got).toMatchObject({
      kind: "ok",
      demo: true,
      feed: { match: { match_id: "demo-wsg-0007", status: "provisional" }, recap: { kind: "ok", match: null } },
    });
  });

  it("reads the player's own rows, and keeps the casts with their character", async () => {
    const tables = {
      matches: [row],
      reports: [
        { character_id: "a", kind: "live recap", body, synced_at: AT },
        { character_id: "a", kind: "log practice", body: logRow.body, synced_at: AT },
        // Another character's newer casts, which must not be used.
        { character_id: "b", kind: "log practice", body: logRow.body, synced_at: "2026-12-15T12:00:00Z" },
      ],
    };
    const got = await liveFeed({ env, accessToken: () => Promise.resolve("token.token"), client: () => client(tables) });
    expect(got).toMatchObject({
      kind: "ok",
      demo: false,
      feed: { match: { map: "Arathi Basin", status: "provisional" }, recap: { match: { casts: { kind: "ok" } } } },
    });
    expect(latestCharacterRows(tables.reports)).toHaveLength(2);
  });

  it("is signed out without a session", async () => {
    const none = await liveFeed({ env, accessToken: () => Promise.resolve(undefined) });
    expect(none).toEqual({ kind: "signed-out" });
    const refused = await liveFeed({
      env,
      accessToken: () => Promise.resolve("token.token"),
      client: () => client({}, false),
    });
    expect(refused).toEqual({ kind: "signed-out" });
  });
});
