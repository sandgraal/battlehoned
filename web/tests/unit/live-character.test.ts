import { describe, expect, it } from "vitest";

import { prepKey } from "@/components/live/LivePanel";
import { liveFeed, type FeedClient } from "@/app/live/data";

function client(tables: Record<string, unknown[]>): FeedClient {
  return {
    auth: { getUser: () => Promise.resolve({ error: null }) },
    from(table) {
      const answer = { data: tables[table] ?? [], error: null };
      const query = Object.assign(Promise.resolve(answer), { in: () => query, order: () => query, limit: () => query });
      return { select: () => query };
    },
  };
}

const env = { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" };
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const match = {
  id: "11111111-1111-4111-8111-111111111111",
  match_id: "m1",
  map_name: "Arathi Basin",
  bracket: "20-29",
  started_at: "2026-12-14T11:00:00Z",
  duration_seconds: 600,
  result: "win",
  status: "final",
  damage: 1,
  healing: 0,
  killing_blows: 1,
  deaths: 0,
  character_id: B,
};

describe("which character the live page's links are about (M28-12)", () => {
  it("takes the recap's character only from a live recap row", async () => {
    const reports = [{ character_id: A, kind: "log practice", body: {}, synced_at: "2026-12-01T00:00:00Z" }];
    const got = await liveFeed({ env, accessToken: () => Promise.resolve("token.token"), client: () => client({ matches: [match], reports }) });
    if (got.kind !== "ok") throw new Error("signed out");
    expect(got.feed.recapCharacter).toBeNull();
    expect(got.feed.matchCharacter).toBe(B);
  });

  it("takes it from the live recap row when there is one", async () => {
    const reports = [
      { character_id: A, kind: "log practice", body: {}, synced_at: "2026-12-01T00:00:00Z" },
      { character_id: B, kind: "live recap", body: { match: null }, synced_at: "2026-12-01T00:00:00Z" },
    ];
    const got = await liveFeed({ env, accessToken: () => Promise.resolve("token.token"), client: () => client({ matches: [match], reports }) });
    if (got.kind !== "ok") throw new Error("signed out");
    expect(got.feed.recapCharacter).toBe(B);
  });
});

describe("when the prep panel is read again (M28-12)", () => {
  const feed = (over: Record<string, unknown> = {}) =>
    ({ match: null, recap: { kind: "not-synced" }, matchCharacter: null, recapCharacter: null, ...over }) as never;
  const synced = (status: string, id = "m1") => ({ id, status });

  it("changes with a first match, its final recap, and another character", () => {
    const none = prepKey(feed());
    const first = prepKey(feed({ matchCharacter: A, match: synced("provisional") }));
    const final = prepKey(feed({ matchCharacter: A, match: synced("final") }));
    const other = prepKey(feed({ matchCharacter: B, match: synced("final") }));
    expect(new Set([none, first, final, other]).size).toBe(4);
  });

  it("stays the same when nothing it is counted from changed", () => {
    expect(prepKey(feed({ matchCharacter: A, match: synced("final") }))).toBe(
      prepKey(feed({ matchCharacter: A, match: synced("final") })),
    );
  });
});
