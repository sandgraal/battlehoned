import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { FollowSaid } from "@/components/plans/FollowSaid";
import { handleReadPlan, type PlanReadClient } from "@/lib/authRoutes";
import { FIRST_MS, followPlan, FOLLOW_LIMIT_MS, planEnded, SLOWEST_MS, type Follow } from "@/lib/planfollow";
import { followWords, LISTS_HOW, LISTS_LATER } from "@/lib/plans";
import { planFollowers, type Run } from "@/lib/planshare";
import { backupSince, changedSince, readPlanRows, undoneSince } from "@/lib/planstate";
import { followed } from "@/components/ui/PlanStateNote";
import { UndoLast } from "@/components/backups/BackupActions";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { RateLimiter } from "@/lib/ratelimit";

// Following a queued plan to its end (M30-29). No network, no clock.

const NOW = Date.parse("2026-12-23T12:00:00Z");
const view = (status: string, over: Record<string, unknown> = {}) => ({
  status,
  createdAt: "2026-12-23T11:59:00Z",
  decidedAt: status === "pending" || status === "claimed" ? null : "2026-12-23T11:59:30Z",
  expiresAt: "2026-12-24T11:59:00Z",
  ...over,
});

type Answer = { status?: number; body?: unknown } | "offline";

/** `answers` in order, the last one repeating; the sleeps move the clock. */
async function follow(answers: Answer[], over: { limitMs?: number; hidden?: () => Promise<void>; alive?: () => boolean } = {}) {
  let t = NOW;
  let at = 0;
  const waits: number[] = [];
  const said: Follow[] = [];
  const send = vi.fn<typeof fetch>(() => {
    const a = answers[Math.min(at++, answers.length - 1)];
    if (a === undefined || a === "offline") return Promise.reject(new Error("offline"));
    return Promise.resolve(Response.json(a.body ?? {}, { status: a.status ?? 200 }));
  });
  await followPlan(
    "p-1",
    {
      send,
      sleep: (ms) => {
        waits.push(ms);
        t += ms;
        return Promise.resolve();
      },
      visible: over.hidden ?? (() => Promise.resolve()),
      now: () => t,
      alive: over.alive ?? (() => true),
      limitMs: over.limitMs,
    },
    (f) => said.push(f),
  );
  return { said, send, waits, last: said.at(-1) };
}

describe("followPlan", () => {
  it("goes from queued to claimed to applied, slowing down, and stops", async () => {
    const got = await follow([{ body: view("pending") }, { body: view("claimed") }, { body: view("applied") }]);
    expect(got.said.map((f) => (f.phase === "waiting" ? [f.phase, f.claimed] : [f.phase]))).toEqual([
      ["waiting", false],
      ["waiting", true],
      ["applied"],
    ]);
    expect(got.send).toHaveBeenCalledTimes(3);
    expect(got.send).toHaveBeenCalledWith("/api/plans?id=p-1", { credentials: "same-origin", cache: "no-store" });
    expect(got.waits[0]).toBe(FIRST_MS);
    expect(got.waits[1]).toBeGreaterThan(FIRST_MS);
    expect(got.last && planEnded(got.last)).toBe(true);
  });

  it.each([
    ["refused", "not-applied"],
    ["declined", "not-applied"],
    ["expired", "expired"],
  ])("ends on %s", async (status, phase) => {
    const got = await follow([{ body: view(status) }]);
    expect(got.last?.phase).toBe(phase);
    expect(got.send).toHaveBeenCalledTimes(1);
  });

  it("calls a pending plan past its time expired", async () => {
    const got = await follow([{ body: view("pending", { expiresAt: "2026-12-23T11:00:00Z" }) }]);
    expect(got.last?.phase).toBe("expired");
  });

  it("ends on a plan that is gone and on a sign-in that is", async () => {
    expect((await follow([{ body: { status: "missing" } }])).last).toEqual({ phase: "missing" });
    const out = await follow([{ status: 401 }]);
    expect(out.last).toEqual({ phase: "signed-out" });
    expect(out.send).toHaveBeenCalledTimes(1);
  });

  it("says it cannot reach the site after two failed looks, and keeps trying", async () => {
    const got = await follow(["offline", { status: 502 }, { body: view("applied") }]);
    expect(got.said[0]).toEqual({ phase: "waiting", claimed: false, unreachable: true });
    expect(got.last?.phase).toBe("applied");
  });

  it("gives up after the limit, never looking faster than the slowest step by then", async () => {
    const got = await follow([{ body: view("pending") }]);
    expect(got.last).toEqual({ phase: "gave-up" });
    expect(got.waits.at(-1)).toBe(SLOWEST_MS);
    const total = got.waits.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(FOLLOW_LIMIT_MS);
    expect(total).toBeLessThan(FOLLOW_LIMIT_MS + SLOWEST_MS);
  });

  it("asks nothing while the tab is hidden", async () => {
    let show: () => void = () => undefined;
    let answered = 0;
    const running = follow([{ body: view("applied") }], {
      hidden: () =>
        new Promise<void>((resolve) => {
          answered += 1;
          show = resolve;
        }),
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(answered).toBe(1);
    show();
    expect((await running).send).toHaveBeenCalledTimes(1);
  });

  it("asks and says nothing once stopped", async () => {
    const got = await follow([{ body: view("applied") }], { alive: () => false });
    expect(got.send).not.toHaveBeenCalled();
    expect(got.said).toEqual([]);
  });
});

describe("what the page says", () => {
  const waiting: Follow = { phase: "waiting", claimed: false, unreachable: false };

  it("tells a waiting player what to do without claiming the app is off", () => {
    expect(followWords(waiting)).toContain("start the app there");
    expect(followWords(waiting)).not.toMatch(/is not running|is off/);
    expect(followWords({ ...waiting, unreachable: true })).toContain("could not be reached");
    expect(followWords({ ...waiting, claimed: true })).toContain("applying it now");
  });

  it("says done, and that lists catch up later", () => {
    expect(followWords({ phase: "applied", at: "x" })).toBe(`Done: applied on your computer. ${LISTS_LATER}`);
  });

  it.each([
    [{ phase: "not-applied", at: "x" }, "If that computer is still connected"],
    [{ phase: "expired", at: "x" }, "Not done: it expired"],
    [{ phase: "missing" }, "no longer on the site"],
    [{ phase: "gave-up" }, "stopped checking"],
    [{ phase: "signed-out" }, "You are signed out"],
  ] as [Follow, string][])("says %j", (f, words) => {
    expect(followWords(f)).toContain(words);
  });

  it("names Sync now first, and leaves the lists out where the page says it", () => {
    expect(LISTS_HOW.indexOf("Sync now")).toBeLessThan(LISTS_HOW.indexOf("play and close"));
    expect(followWords({ phase: "applied", at: "x" }, false)).toBe("Done: applied on your computer.");
  });

  it("offers Check again only after giving up", () => {
    const again = () => undefined;
    expect(renderToStaticMarkup(<FollowSaid follow={{ phase: "gave-up" }} again={again} />)).toContain("plan-look-again");
    expect(renderToStaticMarkup(<FollowSaid follow={waiting} again={again} />)).not.toContain("plan-look-again");
  });
});

// ─── one follower per plan ───────────────────────────────────────────────────

describe("two components on one plan", () => {
  /** Followers whose waits the test releases by hand, answering `statuses` in turn. */
  function harness(statuses: string[]) {
    const sleeps: (() => void)[] = [];
    let at = 0;
    const send = vi.fn<typeof fetch>(() => Promise.resolve(Response.json(view(statuses[at++] ?? "applied"))));
    const open = vi.fn((): Run => ({
      deps: {
        send,
        sleep: () => new Promise<void>((resolve) => sleeps.push(resolve)),
        visible: () => Promise.resolve(),
        now: () => NOW,
      },
      cancel: () => undefined,
    }));
    const step = async () => {
      sleeps.shift()?.();
      await new Promise((r) => setTimeout(r, 0));
    };
    return { followers: planFollowers(open), send, open, step };
  }

  it("make one GET at a time and one re-read at the end", async () => {
    const h = harness(["claimed", "pending", "applied"]);
    const refresh = vi.fn();
    const [a, b] = [vi.fn(), vi.fn()];
    h.followers.subscribe("p", a, refresh);
    h.followers.subscribe("p", b, refresh);
    await h.step();
    expect(h.followers.get("p").claimed).toBe(true);
    await h.step();
    // Claimed, then handed back: pending again.
    expect(h.followers.get("p").claimed).toBe(false);
    await h.step();
    expect(h.followers.get("p").follow?.phase).toBe("applied");
    expect(h.open).toHaveBeenCalledTimes(1);
    expect(h.send).toHaveBeenCalledTimes(3);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(a).toHaveBeenCalledTimes(3);
    expect(b).toHaveBeenCalledTimes(3);
  });

  it("do not ask or re-read again when one comes back after the end", async () => {
    const h = harness(["applied"]);
    const refresh = vi.fn();
    const off = h.followers.subscribe("p", vi.fn(), refresh);
    await h.step();
    off();
    h.followers.subscribe("p", vi.fn(), refresh);
    await h.step();
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("stop asking when the last one goes", async () => {
    const h = harness(["pending"]);
    const [a, b] = [vi.fn(), vi.fn()];
    const offA = h.followers.subscribe("p", a, vi.fn());
    const offB = h.followers.subscribe("p", b, vi.fn());
    offA();
    offB();
    await h.step();
    expect(h.send).not.toHaveBeenCalled();
  });
});

describe("the note's words", () => {
  const [plan] = readPlanRows([
    { id: "p", kind: "snap_create", body: {}, status: "claimed", created_at: "2026-12-23T11:00:00Z", expires_at: "2999-01-01T00:00:00Z" },
  ]);

  it("says waiting again once a claimed plan is handed back", () => {
    if (!plan) throw new Error("no plan");
    const waiting: Follow = { phase: "waiting", claimed: false, unreachable: false };
    expect(followed(waiting, plan, false).words).toBe("Waiting for your computer");
    expect(followed(null, plan, true).words).toBe("Being applied on your computer");
  });
});

describe("what the Backups page knows is behind", () => {
  const plans = readPlanRows(
    [
      { kind: "snap_create", body: {}, status: "applied", decided_at: "2026-12-23T12:00:00Z" },
      { kind: "cvar_set", body: {}, status: "applied", decided_at: "2026-12-23T13:00:00Z", snapshot_id: "s" },
      { kind: "cvar_set", body: {}, status: "applied", decided_at: "2026-12-23T14:00:00Z" },
      { kind: "undo", body: { expect: "tx1" }, status: "applied", decided_at: "2026-12-23T12:30:00Z" },
    ].map((r) => ({ ...r, created_at: "2026-12-23T11:00:00Z" })),
  );

  it("takes the newest backup made after the list was sent", () => {
    expect(backupSince(plans, "2026-12-23T11:00:00Z")).toBe("2026-12-23T13:00:00Z");
    expect(backupSince(plans, "2026-12-23T13:30:00Z")).toBeNull();
  });

  it("knows a change went through the gate since the report", () => {
    expect(changedSince(plans, "2026-12-23T12:00:00Z")).toBe("2026-12-23T13:00:00Z");
    expect(changedSince(plans, "2026-12-23T13:30:00Z")).toBeNull();
  });

  it("does not name an older change as the last one", () => {
    const last = { id: "0000000001-d08d8161", label: "constructed change", state: "done" };
    const on = (node: React.ReactNode) => renderToStaticMarkup(<PlanSetupProvider setup={{ kind: "on" }}>{node}</PlanSetupProvider>);
    const html = on(<UndoLast last={last} newer="23 Dec 2026" />);
    expect(html).toContain("A newer change was made from this site 23 Dec 2026");
    expect(html).not.toContain("nothing is undone");
    expect(html).not.toContain("constructed change");
    expect(html).not.toContain('data-testid="apply-on-pc"');
    expect(html).toMatch(/data-testid="local-command-text">battlehoned undo</);
    expect(on(<UndoLast last={last} />)).toContain("constructed change");
    expect(on(<UndoLast last={last} />)).toContain('data-testid="apply-on-pc"');
  });

  it("knows the named change was undone since the report", () => {
    expect(undoneSince(plans, "tx1", "2026-12-23T12:00:00Z")).toBe("2026-12-23T12:30:00Z");
    expect(undoneSince(plans, "tx2", "2026-12-23T12:00:00Z")).toBeNull();
    expect(undoneSince(plans, "tx1", "2026-12-23T12:45:00Z")).toBeNull();
  });
});

// ─── the route ───────────────────────────────────────────────────────────────

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
};
const MINE = "11111111-1111-4111-8111-111111111111";
const THEIRS = "22222222-2222-4222-8222-222222222222";
const ROWS = [
  { id: MINE, player_id: "alice", status: "applied", created_at: "c", decided_at: "d", expires_at: "e", body: { secret: 1 } },
  { id: THEIRS, player_id: "bob", status: "pending", created_at: "c", decided_at: null, expires_at: "e", body: {} },
];

function database(failing = false) {
  const selected: string[] = [];
  const client = (_config: unknown, token: string): PlanReadClient => ({
    auth: {
      getUser: () =>
        Promise.resolve(
          token === "alice.token.value" ? { error: null, data: { user: { id: "alice" } } } : { error: new Error("bad") },
        ),
    },
    from: () => ({
      select: (columns) => {
        selected.push(columns);
        return {
          eq: (a, x) => ({
            eq: (b, y) => ({
              maybeSingle: () => {
                const row = ROWS.find((r) => r[a as "id"] === x && r[b as "id"] === y) ?? null;
                return Promise.resolve({ data: failing ? null : row, error: failing ? { message: "secret detail" } : null });
              },
            }),
          }),
        };
      },
    }),
  });
  return { client, selected };
}

function get(query: string, cookie = "__Host-wl_access=alice.token.value"): Request {
  return new Request(`https://site.example/api/plans${query}`, { headers: { cookie } });
}

const read = (request: Request, db = database(), limiter = new RateLimiter(100, 60_000)) =>
  handleReadPlan(request, { env: ENV, client: db.client, limiter });

describe("GET /api/plans?id=", () => {
  it("answers the player's own plan with its status and times, no body", async () => {
    const db = database();
    const reply = await read(get(`?id=${MINE}`), db);
    expect(reply.status).toBe(200);
    expect(reply.headers.get("cache-control")).toBe("private, no-store");
    expect(await reply.json()).toEqual({ status: "applied", createdAt: "c", decidedAt: "d", expiresAt: "e" });
    expect(db.selected).toEqual(["status, created_at, decided_at, expires_at"]);
  });

  it.each([THEIRS, "33333333-3333-4333-8333-333333333333", "not-an-id"])("gives nothing for %s", async (id) => {
    const reply = await read(get(`?id=${id}`));
    expect(await reply.json()).toEqual({ status: "missing" });
  });

  it.each([
    ["no cookie", get(`?id=${MINE}`, ""), 401],
    ["a refused token", get(`?id=${MINE}`, "__Host-wl_access=other.token.value"), 401],
    ["no id", get(""), 400],
    ["another parameter", get(`?id=${MINE}&x=1`), 400],
  ])("refuses %s", async (_, request, status) => {
    const reply = await read(request);
    expect(reply.status).toBe(status);
    expect(reply.headers.get("cache-control")).toBe("private, no-store");
  });

  it("limits one address, and keeps the database's words to itself", async () => {
    const limiter = new RateLimiter(1, 60_000);
    expect((await read(get(`?id=${MINE}`), database(), limiter)).status).toBe(200);
    expect((await read(get(`?id=${MINE}`), database(), limiter)).status).toBe(429);
    const failed = await read(get(`?id=${MINE}`), database(true));
    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ error: "unavailable" });
  });
});
