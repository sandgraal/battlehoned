import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { demoSummaries } from "@/lib/data";
import {
  applyMatchChange,
  liveRecapFromRow,
  liveRecapFromSummary,
  LIVE_COLUMNS,
  POLL_MS,
  pollRecent,
  readRecent,
  recentRowsFetcher,
  reconcileRows,
  type LiveRecap,
  type LiveState,
  type MatchChange,
} from "@/lib/live";

// Constructed: rows shaped like public.matches
// (M26-05's columns). Not captures; the names are made up.

const PLAYER = "00000000-0000-4000-8000-00000000000a";
const MATCH = "a".repeat(64);

function row(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "0b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a",
    player_id: PLAYER,
    character_id: "1b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a",
    match_id: MATCH,
    map_name: "Warsong Gulch",
    kind: "battleground",
    bracket: "20-29",
    level: 29,
    started_at: "2026-12-13T21:04:00+00:00",
    duration_seconds: 1142,
    result: "win",
    status: "provisional",
    damage: 40100,
    healing: 6000,
    killing_blows: 5,
    deaths: 2,
    classes: [],
    team_score: null,
    // The private summary rides along on the player's own row; the live
    // panel never reads it.
    summary: { killers: [{ name: "Grimfang" }], opponents: [{ name: "Vexmoor" }] },
    ...over,
  };
}

const insert = (r: unknown): MatchChange => ({ eventType: "INSERT", new: r, old: {} });
const update = (r: unknown): MatchChange => ({ eventType: "UPDATE", new: r, old: {} });

describe("the push handler", () => {
  it("shows a new provisional recap at once, then replaces it in place with the final", () => {
    let list: LiveRecap[] = [];
    list = applyMatchChange(list, insert(row()));
    expect(list).toHaveLength(1);
    expect(list[0]?.status).toBe("provisional");
    expect(list[0]?.stats.damage).toBe(40100);

    list = applyMatchChange(
      list,
      update(row({ status: "final", damage: 48210, killing_blows: 6, updated_at: "later" })),
    );
    expect(list).toHaveLength(1);
    expect(list[0]?.match_id).toBe(MATCH);
    expect(list[0]?.status).toBe("final");
    expect(list[0]?.stats).toEqual({ damage: 48210, healing: 6000, killing_blows: 6, deaths: 2 });
  });

  it("replaces in place among other recaps, keeping the order", () => {
    const other = row({ id: "2b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a", match_id: "b".repeat(64) });
    let list = applyMatchChange([], insert(row()));
    list = applyMatchChange(list, insert(other));
    expect(list.map((r) => r.match_id)).toEqual(["b".repeat(64), MATCH]);
    list = applyMatchChange(list, update(row({ status: "final" })));
    expect(list.map((r) => [r.match_id, r.status])).toEqual([
      ["b".repeat(64), "provisional"],
      [MATCH, "final"],
    ]);
  });

  it("a final that arrives as an INSERT for the same match also replaces it", () => {
    let list = applyMatchChange([], insert(row()));
    list = applyMatchChange(list, insert(row({ status: "final" })));
    expect(list).toHaveLength(1);
    expect(list[0]?.status).toBe("final");
  });

  it("a late provisional never replaces the final", () => {
    let list = applyMatchChange([], insert(row({ status: "final", damage: 48210 })));
    list = applyMatchChange(list, update(row({ status: "provisional", damage: 1 })));
    expect(list[0]?.status).toBe("final");
    expect(list[0]?.stats.damage).toBe(48210);
  });

  it("removes a deleted recap by its row id", () => {
    let list = applyMatchChange([], insert(row()));
    list = applyMatchChange(list, { eventType: "DELETE", new: {}, old: { id: row().id } });
    expect(list).toEqual([]);
  });

  it("drops an event whose row does not have the expected shape", () => {
    const list = applyMatchChange([], insert(row()));
    for (const bad of [
      null,
      "row",
      row({ id: "not-a-uuid" }),
      row({ status: "done" }),
      row({ result: "victory" }),
      row({ damage: -1 }),
      row({ damage: "lots" }),
      row({ map_name: 7 }),
      row({ bracket: 20 }),
    ]) {
      expect(applyMatchChange(list, update(bad))).toEqual(list);
    }
  });

  it("reads a bigint sent as a numeric string", () => {
    expect(liveRecapFromRow(row({ damage: "123456" }))?.stats.damage).toBe(123456);
  });

  it("never reads the private summary", () => {
    const recap = liveRecapFromRow(row());
    const json = JSON.stringify(recap);
    expect(json).not.toContain("Grimfang");
    expect(json).not.toContain("Vexmoor");
    expect(recap).not.toHaveProperty("summary");
  });
});

describe("the push handler, seeded from the page", () => {
  // The list starts from the server-rendered recaps, as /me renders it.
  const summaries = demoSummaries();
  const provisional = summaries.find((m) => m.status === "provisional");
  if (!provisional) throw new Error("fixtures need a provisional match");
  const seeded = summaries.map((m) => liveRecapFromSummary(m));
  const at = seeded.findIndex((r) => r.match_id === provisional.match_id);

  it("a final event replaces the provisional already on the page, in place, with no duplicate", () => {
    expect(seeded[at]?.status).toBe("provisional");
    const final = row({
      // The row's random share id differs from the page's link id; the
      // stable match id is what pairs them.
      id: "3b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a",
      match_id: provisional.match_id,
      status: "final",
      damage: 99999,
    });
    const list = applyMatchChange(seeded, update(final));
    expect(list).toHaveLength(seeded.length);
    expect(list.filter((r) => r.match_id === provisional.match_id)).toHaveLength(1);
    expect(list[at]?.status).toBe("final");
    expect(list[at]?.stats.damage).toBe(99999);
    // The character name the page showed stays.
    expect(list[at]?.player).toEqual({ name: provisional.player.name, class: provisional.player.class });
    // Every other row is untouched and in its place.
    list.forEach((r, i) => {
      if (i !== at) expect(r).toBe(seeded[i]);
    });
  });

  it("the same final arriving as an INSERT also replaces in place", () => {
    const list = applyMatchChange(
      seeded,
      insert(row({ match_id: provisional.match_id, status: "final" })),
    );
    expect(list).toHaveLength(seeded.length);
    expect(list[at]?.status).toBe("final");
  });

  it("a new match goes on top of the seeded list", () => {
    const list = applyMatchChange(seeded, insert(row({ match_id: "c".repeat(64) })));
    expect(list).toHaveLength(seeded.length + 1);
    expect(list[0]?.match_id).toBe("c".repeat(64));
    expect(list.slice(1)).toEqual(seeded);
  });

  it("a delete for a row not on the page, another player's, changes nothing", () => {
    const list = applyMatchChange(seeded, {
      eventType: "DELETE",
      new: {},
      old: { id: "4b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a" },
    });
    expect(list).toEqual(seeded);
  });
});

/** A stand-in for `document`'s visibility. */
function fakePage() {
  const listeners = new Set<() => void>();
  const page = {
    visibilityState: "visible",
    addEventListener: (_: "visibilitychange", cb: () => void) => void listeners.add(cb),
    removeEventListener: (_: "visibilitychange", cb: () => void) => void listeners.delete(cb),
  };
  return {
    page,
    listeners,
    show(state: "visible" | "hidden") {
      page.visibilityState = state;
      for (const cb of [...listeners]) cb();
    },
  };
}

/** The page's list, kept by merging each poll, as the component's reducer does. */
function harness(read: () => Promise<unknown[] | null>, seed: LiveRecap[] = []) {
  const doc = fakePage();
  const states: LiveState[] = [];
  let list = seed;
  const stop = pollRecent(read, { onRows: (rows) => (list = reconcileRows(list, rows)), onState: (s) => states.push(s) }, doc.page);
  return { doc, states, stop, list: () => list };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the poll", () => {
  const seededSummaries = demoSummaries();
  const seed = seededSummaries.map((m) => liveRecapFromSummary(m));

  it("reads at once, then every 20 seconds while the page is visible", async () => {
    vi.useFakeTimers();
    const read = vi.fn(() => Promise.resolve([row()]));
    const h = harness(read);
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
    expect(h.states).toEqual(["connecting", "live"]);
    expect(h.list()).toHaveLength(1);
    expect(POLL_MS).toBeGreaterThanOrEqual(15_000);
    expect(POLL_MS).toBeLessThanOrEqual(30_000);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(read).toHaveBeenCalledTimes(2);
    expect(h.list()).toHaveLength(1);
    h.stop();
    await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    expect(read).toHaveBeenCalledTimes(2);
    expect(h.doc.listeners.size).toBe(0);
  });

  it("asks nothing while hidden, and reads when shown again", async () => {
    vi.useFakeTimers();
    const read = vi.fn(() => Promise.resolve([]));
    const h = harness(read);
    await vi.advanceTimersByTimeAsync(0);
    h.doc.show("hidden");
    await vi.advanceTimersByTimeAsync(POLL_MS * 4);
    expect(read).toHaveBeenCalledTimes(1);
    h.doc.show("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(2);
    h.stop();
  });

  it("says reconnecting on a failure and tries again; an expired sign-in ends it", async () => {
    vi.useFakeTimers();
    const read = vi
      .fn<() => Promise<unknown[] | null>>()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce([row()])
      .mockResolvedValue(null);
    const h = harness(read);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.states.at(-1)).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(h.states.at(-1)).toBe("live");
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(h.states.at(-1)).toBe("signed-out");
    await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("merges a missed recap and a provisional turned final, and never takes a final back", () => {
    const provisional = seededSummaries.find((m) => m.status === "provisional");
    if (!provisional) throw new Error("fixtures need a provisional match");
    const missed = row({ id: "5b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a", match_id: "e".repeat(64) });
    const merged = reconcileRows(seed, [missed, row({ match_id: provisional.match_id, status: "final", damage: 77777 })]);
    expect(merged).toHaveLength(seed.length + 1);
    expect(merged[0]?.match_id).toBe("e".repeat(64));
    const final = merged.find((r) => r.match_id === provisional.match_id);
    expect(final?.status).toBe("final");
    expect(final?.stats.damage).toBe(77777);
    const back = reconcileRows(merged, [row({ match_id: provisional.match_id, status: "provisional" })]);
    expect(back.find((r) => r.match_id === provisional.match_id)?.status).toBe("final");
  });

  it("reconcileRows merges under the same rules", () => {
    const merged = reconcileRows(seed, [
      row({ id: "7b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a", match_id: "a1".repeat(32) }),
      row({ id: "8b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a", match_id: "b1".repeat(32) }),
    ]);
    expect(merged.slice(0, 2).map((r) => r.match_id)).toEqual(["a1".repeat(32), "b1".repeat(32)]);
    expect(merged.slice(2)).toEqual(seed);
  });

  it("reads this site only, and tells an expired sign-in from a failure", async () => {
    const ask = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ rows: [1] })));
    expect(await readRecent(ask)).toEqual([1]);
    expect(ask).toHaveBeenCalledWith("/api/me/recent", { cache: "no-store", credentials: "same-origin" });
    ask.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect(await readRecent(ask)).toBeNull();
    ask.mockResolvedValueOnce(Response.json({ error: "unavailable" }, { status: 502 }));
    await expect(readRecent(ask)).rejects.toThrow("502");
  });
});

describe("the reconcile read", () => {
  it("reads the player's newest rows through RLS, the allowlisted columns only", async () => {
    const asked: Record<string, unknown> = {};
    const query = {
      select(cols: string) {
        asked.select = cols;
        return query;
      },
      eq(col: string, value: string) {
        asked.eq = [col, value];
        return query;
      },
      order(col: string, opts: unknown) {
        asked.order = [col, opts];
        return query;
      },
      limit(n: number) {
        asked.limit = n;
        return Promise.resolve({ data: [row()], error: null });
      },
    };
    const client = {
      from(table: string) {
        asked.from = table;
        return query;
      },
    } as unknown as Pick<SupabaseClient, "from">;
    const rows = await recentRowsFetcher(client, PLAYER)();
    expect(rows).toHaveLength(1);
    expect(asked.from).toBe("matches");
    expect(asked.select).toBe(LIVE_COLUMNS);
    expect(String(asked.select)).not.toContain("summary");
    expect(asked.eq).toEqual(["player_id", PLAYER]);
    expect(asked.order).toEqual(["started_at", { ascending: false }]);
    expect(asked.limit).toBe(50);
  });

  it("throws on a database error", async () => {
    const query = {
      select: () => query,
      eq: () => query,
      order: () => query,
      limit: () => Promise.resolve({ data: null, error: { message: "nope" } }),
    };
    const client = { from: () => query } as unknown as Pick<SupabaseClient, "from">;
    await expect(recentRowsFetcher(client, PLAYER)()).rejects.toThrow("matches: nope");
  });
});
