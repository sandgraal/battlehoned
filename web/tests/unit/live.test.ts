import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { demoSummaries } from "@/lib/data";
import {
  applyMatchChange,
  liveRecapFromRow,
  liveRecapFromSummary,
  LIVE_COLUMNS,
  RECONCILE_RETRY_MS,
  recentRowsFetcher,
  reconcileRows,
  stateForStatus,
  subscribeToMatches,
  type LiveRecap,
  type LiveState,
  type MatchChange,
} from "@/lib/live";

// Constructed: rows shaped like public.matches as Realtime delivers them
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

describe("the connection state", () => {
  it("is live once subscribed and reconnecting after a loss", () => {
    expect(stateForStatus("SUBSCRIBED")).toBe("live");
    expect(stateForStatus("CHANNEL_ERROR")).toBe("reconnecting");
    expect(stateForStatus("TIMED_OUT")).toBe("reconnecting");
    expect(stateForStatus("CLOSED")).toBe("reconnecting");
    expect(stateForStatus("SOMETHING_ELSE")).toBeNull();
  });
});

/** A stand-in for supabase-js's channel API, recording what was asked of it. */
function fakeClient() {
  const calls: { channel?: string; filter?: unknown; removed: boolean } = { removed: false };
  let onChange: ((p: unknown) => void) | undefined;
  let onStatus: ((s: string) => void) | undefined;
  const channel = {
    on(_type: string, filter: unknown, cb: (p: unknown) => void) {
      calls.filter = filter;
      onChange = cb;
      return channel;
    },
    subscribe(cb: (s: string) => void) {
      onStatus = cb;
      return channel;
    },
  };
  const client = {
    channel(name: string) {
      calls.channel = name;
      return channel;
    },
    removeChannel() {
      calls.removed = true;
      return Promise.resolve("ok");
    },
  };
  return {
    client: client as unknown as Pick<SupabaseClient, "channel" | "removeChannel">,
    calls,
    emit: (p: unknown) => onChange?.(p),
    status: (s: string) => onStatus?.(s),
    subscribed: () => onChange !== undefined,
  };
}

/** Lets pending promise callbacks run. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A deferred read: the test decides when, and with what, it settles. */
function deferredFetch() {
  const calls: { resolve: (rows: unknown[]) => void; reject: (e: Error) => void }[] = [];
  const fetchRecent = () =>
    new Promise<unknown[]>((resolve, reject) => {
      calls.push({ resolve, reject });
    });
  return { fetchRecent, calls };
}

/** The page's list, kept by applying each change, as the component's reducer does. */
function harness(seed: LiveRecap[] = []) {
  const fake = fakeClient();
  const read = deferredFetch();
  const states: LiveState[] = [];
  let list = seed;
  const stop = subscribeToMatches(
    fake.client,
    PLAYER,
    { onChange: (c) => (list = applyMatchChange(list, c)), onState: (s) => states.push(s) },
    read.fetchRecent,
  );
  return { fake, read, states, stop, list: () => list };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the subscription", () => {
  it("subscribes to the player's own matches and feeds the handler", async () => {
    const h = harness();
    expect(h.fake.calls.channel).toBe(`matches:${PLAYER}`);
    expect(h.fake.calls.filter).toEqual({
      event: "*",
      schema: "public",
      table: "matches",
      filter: `player_id=eq.${PLAYER}`,
    });
    h.fake.status("SUBSCRIBED");
    h.read.calls[0]?.resolve([]);
    await flush();
    h.fake.emit({ eventType: "INSERT", new: row(), old: {} });
    expect(h.states).toEqual(["connecting", "live"]);
    expect(h.list()).toHaveLength(1);

    h.stop();
    expect(h.fake.calls.removed).toBe(true);
    // After stopping, nothing more reaches the page, not even the CLOSED.
    h.fake.status("CLOSED");
    h.fake.emit({ eventType: "INSERT", new: row({ match_id: "d".repeat(64) }), old: {} });
    expect(h.states).toEqual(["connecting", "live"]);
    expect(h.list()).toHaveLength(1);
  });

  it("makes no subscription for a player id that is not a UUID", () => {
    const fake = fakeClient();
    const states: LiveState[] = [];
    const read = deferredFetch();
    subscribeToMatches(
      fake.client,
      "x,player_id=neq.0",
      { onChange: () => undefined, onState: (s) => states.push(s) },
      read.fetchRecent,
    );
    expect(fake.calls.channel).toBeUndefined();
    expect(fake.subscribed()).toBe(false);
    expect(states).toEqual([]);
    expect(read.calls).toHaveLength(0);
  });
});

describe("the reconcile on SUBSCRIBED", () => {
  const seededSummaries = demoSummaries();
  const seed = seededSummaries.map((m) => liveRecapFromSummary(m));

  it("is not live until the reconcile has read and merged the rows", async () => {
    const h = harness(seed);
    h.fake.status("SUBSCRIBED");
    expect(h.read.calls).toHaveLength(1);
    expect(h.states).toEqual(["connecting"]);
    h.read.calls[0]?.resolve([]);
    await flush();
    expect(h.states).toEqual(["connecting", "live"]);
  });

  it("picks up a recap synced between the page's render and the subscription", async () => {
    const h = harness(seed);
    const missed = row({ id: "5b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a", match_id: "e".repeat(64) });
    h.fake.status("SUBSCRIBED");
    // The read returns the player's newest rows: the missed one, then the
    // ones already on the page (by match id).
    h.read.calls[0]?.resolve([
      missed,
      ...seededSummaries.map((m, i) =>
        row({
          id: `6b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e${String(i).padStart(2, "0")}`,
          match_id: m.match_id,
          status: m.status,
        }),
      ),
    ]);
    await flush();
    const list = h.list();
    expect(list).toHaveLength(seed.length + 1);
    expect(list[0]?.match_id).toBe("e".repeat(64));
    for (const m of seededSummaries) {
      expect(list.filter((r) => r.match_id === m.match_id)).toHaveLength(1);
    }
    expect(h.states.at(-1)).toBe("live");
  });

  it("a provisional that turned final while disconnected is final after the reconnect", async () => {
    const provisional = seededSummaries.find((m) => m.status === "provisional");
    if (!provisional) throw new Error("fixtures need a provisional match");
    const h = harness(seed);
    h.fake.status("SUBSCRIBED");
    h.read.calls[0]?.resolve([]);
    await flush();
    // The connection drops; the final syncs while it is down, so no event comes.
    h.fake.status("CHANNEL_ERROR");
    expect(h.states.at(-1)).toBe("reconnecting");
    h.fake.status("SUBSCRIBED");
    expect(h.states.at(-1)).toBe("reconnecting");
    h.read.calls[1]?.resolve([
      row({ match_id: provisional.match_id, status: "final", damage: 77777 }),
    ]);
    await flush();
    const list = h.list();
    expect(list).toHaveLength(seed.length);
    const at = seed.findIndex((r) => r.match_id === provisional.match_id);
    expect(list[at]?.status).toBe("final");
    expect(list[at]?.stats.damage).toBe(77777);
    expect(list.filter((r) => r.match_id === provisional.match_id)).toHaveLength(1);
    expect(h.states.at(-1)).toBe("live");
  });

  it("a reconcile never takes a final back to provisional", async () => {
    const h = harness(seed);
    h.fake.status("SUBSCRIBED");
    // A final arrives live while the read is in flight; the read is older.
    h.fake.emit({ eventType: "UPDATE", new: row({ status: "final", damage: 5 }), old: {} });
    h.read.calls[0]?.resolve([row({ status: "provisional", damage: 1 })]);
    await flush();
    const r = h.list().find((x) => x.match_id === MATCH);
    expect(r?.status).toBe("final");
    expect(r?.stats.damage).toBe(5);
  });

  it("a superseded reconcile is ignored, and a failed one retries", async () => {
    vi.useFakeTimers();
    const h = harness(seed);
    h.fake.status("SUBSCRIBED");
    h.fake.status("TIMED_OUT");
    h.fake.status("SUBSCRIBED");
    // The first read belongs to the lost connection: its result is dropped.
    h.read.calls[0]?.resolve([row({ match_id: "f".repeat(64) })]);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.list().some((r) => r.match_id === "f".repeat(64))).toBe(false);
    expect(h.states.at(-1)).toBe("reconnecting");
    // The second read fails: still not live, and it is tried again.
    h.read.calls[1]?.reject(new Error("down"));
    await vi.advanceTimersByTimeAsync(0);
    expect(h.states.at(-1)).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(RECONCILE_RETRY_MS);
    expect(h.read.calls).toHaveLength(3);
    h.read.calls[2]?.resolve([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.states.at(-1)).toBe("live");
    h.stop();
  });

  it("reconcileRows merges under the same rules", () => {
    const merged = reconcileRows(seed, [
      row({ id: "7b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a", match_id: "a1".repeat(32) }),
      row({ id: "8b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a", match_id: "b1".repeat(32) }),
    ]);
    expect(merged.slice(0, 2).map((r) => r.match_id)).toEqual(["a1".repeat(32), "b1".repeat(32)]);
    expect(merged.slice(2)).toEqual(seed);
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

  it("throws on a database error, so the reconcile retries", async () => {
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
