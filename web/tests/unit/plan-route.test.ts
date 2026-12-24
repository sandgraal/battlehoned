import { describe, expect, it, vi } from "vitest";

import addons from "../../fixtures/plans/addons.json";
import profile from "../../fixtures/plans/profile.json";
import proposal from "../../fixtures/plans/proposal.json";
import { handleQueuePlan } from "@/lib/authRoutes";
import { postPlan, readPlan, type Plan } from "@/lib/plans";
import { RateLimiter } from "@/lib/ratelimit";

// Apply on my PC's route (M27-30). The client is a stand-in (ADR-0012).

const ORIGIN = "https://site.example";
const ENV = {
  NEXT_PUBLIC_SITE_URL: ORIGIN,
  NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_x",
};
const TOKEN = "alice.token.value";

function database(error: { code?: string; message: string } | null = null) {
  const inserted: unknown[] = [];
  const asked: { key: string; token: string }[] = [];
  const client = (config: { publishableKey: string }, token: string) => {
    asked.push({ key: config.publishableKey, token });
    return {
      auth: { getUser: () => Promise.resolve({ error: token === TOKEN ? null : new Error("bad") }) },
      from: () => ({
        insert: (row: unknown) => {
          inserted.push(row);
          const single = () => Promise.resolve({ data: error ? null : { id: "p1", expires_at: "later" }, error });
          return { select: () => ({ single }) };
        },
      }),
    };
  };
  return { client, inserted, asked };
}

function post(body: string, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}/api/plans`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", cookie: `__Host-wl_access=${TOKEN}`, ...headers },
    body,
  });
}

const send = (request: Request, db = database(), limiter = new RateLimiter(100, 60_000)) =>
  handleQueuePlan(request, { env: ENV, client: db.client, limiter });

describe("readPlan", () => {
  it.each([
    ["addons", addons],
    ["profile", profile],
    ["proposal", proposal],
  ])("takes the %s plan the pages build", (_, plan) => {
    expect(readPlan(plan)).toEqual(plan);
  });

  it.each([
    null,
    [],
    { kind: "profile" },
    { kind: "nothing", body: {} },
    { kind: "profile", body: { profile: "../x" } },
    { kind: "profile", body: { profile: "keys" }, player_id: "other" },
    { kind: "profile", body: { profile: "keys", more: "x" } },
    { kind: "addons", body: { character: "1/A", addon: "x", state: "gone" } },
    { kind: "addons", body: { character: "1/A", addon: "../x", state: "enabled" } },
    { kind: "proposal", body: { character: "1/A", changes: [] } },
    { kind: "proposal", body: { character: "1/A", changes: [{ op: "toString" }] } },
    { kind: "proposal", body: { character: "1/A", changes: [{ op: "unbind", key: 1 }] } },
    { kind: "proposal", body: { character: "1/A", changes: [{ op: "unbind", key: "F", extra: "x" }] } },
  ])("refuses %j", (plan) => {
    expect(readPlan(plan)).toBeNull();
  });
});

describe("POST /api/plans", () => {
  const body = JSON.stringify(profile);

  it("queues the plan as the cookie's player, with the publishable key", async () => {
    const db = database();
    const reply = await send(post(body), db);
    expect(reply.status).toBe(200);
    expect(reply.headers.get("cache-control")).toBe("private, no-store");
    expect(await reply.json()).toEqual({ kind: "queued", id: "p1", expiresAt: "later" });
    expect(db.inserted).toEqual([{ kind: "profile", body: profile.body }]);
    expect(db.asked).toEqual([{ key: "sb_publishable_x", token: TOKEN }]);
  });

  it.each([
    ["a foreign origin", post(body, { origin: "https://evil.example" }), 403],
    ["no origin", post(body, { origin: "" }), 403],
    ["a form post", post(body, { "content-type": "text/plain" }), 415],
    ["no cookie", post(body, { cookie: "" }), 401],
    ["a refused token", post(body, { cookie: "__Host-wl_access=other.token.value" }), 401],
    ["no JSON", post("{"), 400],
    ["a bad plan", post(JSON.stringify({ kind: "profile", body: {} })), 400],
    ["a body too large", post(" ".repeat(256 * 1024 + 1)), 413],
  ])("refuses %s and inserts nothing", async (_, request, status) => {
    const db = database();
    const reply = await send(request, db);
    expect(reply.status).toBe(status);
    expect(reply.headers.get("cache-control")).toBe("private, no-store");
    expect(db.inserted).toEqual([]);
  });

  it("limits one address", async () => {
    const db = database();
    const limiter = new RateLimiter(1, 60_000);
    expect((await send(post(body), db, limiter)).status).toBe(200);
    expect((await send(post(body), db, limiter)).status).toBe(429);
    expect(db.inserted).toHaveLength(1);
  });

  it.each([
    ["23503", 409, "no-device"],
    ["54000", 429, "too-many"],
    ["42501", 502, "failed"],
  ])("answers the database's %s as %i", async (code, status, kind) => {
    const reply = await send(post(body), database({ code, message: "secret detail" }));
    expect(reply.status).toBe(status);
    expect(await reply.json()).toEqual({ kind });
  });
});

describe("the button's post", () => {
  const plan = profile as Plan;

  it("sends the plan to this site, with no token", async () => {
    const ask = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ kind: "queued", id: "p", expiresAt: "t" })));
    expect(await postPlan(plan, ask)).toEqual({ kind: "queued", id: "p", expiresAt: "t" });
    expect(ask).toHaveBeenCalledWith("/api/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(plan),
      credentials: "same-origin",
      cache: "no-store",
    });
  });

  it.each([
    [401, {}, "signed-out"],
    [409, { kind: "no-device" }, "no-device"],
    [429, { kind: "too-many" }, "too-many"],
    [429, { error: "rate-limited" }, "failed"],
    [502, "not an object", "failed"],
  ])("reads a %i answer", async (status, answer, kind) => {
    const ask = vi.fn<typeof fetch>(() => Promise.resolve(Response.json(answer, { status })));
    expect(await postPlan(plan, ask)).toEqual({ kind });
  });
});
