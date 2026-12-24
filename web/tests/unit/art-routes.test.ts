import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { MAX_BYTES, MAX_PICTURES } from "@/components/art/model";
import { artView, bannerPicture, type ArtClient } from "@/lib/art";
import { handlePin, handleRemove, handleUnpin, handleUpload, type ArtStore } from "@/lib/artroutes";
import { RateLimiter } from "@/lib/ratelimit";

// The art routes with a fake database, bucket and store: no network (ADR-0012).

const ORIGIN = "https://site.example";
const ENV = {
  NEXT_PUBLIC_SITE_URL: ORIGIN,
  NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_x",
};
const TOKEN = "alice.token.value";
const ME = "11111111-1111-4111-8111-111111111111";
const CHAR = "33333333-3333-4333-8333-333333333333";
const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function fake(opts: { stored?: number; pinError?: { code?: string } | null; removeError?: boolean } = {}) {
  const objects = new Set(Array.from({ length: opts.stored ?? 1 }, (_, i) => u(i + 1)));
  const calls = { filters: [] as string[][], inserted: [] as Record<string, unknown>[], removed: [] as string[], deleted: 0 };
  const query = (filters: string[][]) => {
    const q = {
      eq: (c: string, v: string) => (filters.push([c, v]), q),
      is: (c: string) => (filters.push([c, "null"]), q),
      then: (ok: (v: unknown) => unknown) => (calls.filters.push(...filters), ok({ data: [], error: null })),
    };
    return q;
  };
  const client = (_c: unknown, token: string): ArtClient =>
    ({
      auth: {
        getUser: () =>
          Promise.resolve(token === TOKEN ? { error: null, data: { user: { id: ME } } } : { error: new Error("bad") }),
      },
      from: () => ({
        select: () => ({ then: (ok: (v: unknown) => unknown) => ok({ data: [], error: null }) }),
        insert: (row: Record<string, unknown>) => {
          calls.inserted.push(row);
          return Promise.resolve({ error: opts.pinError ?? null });
        },
        delete: () => {
          calls.deleted += 1;
          return query([]);
        },
      }),
      storage: {
        from: () => ({
          list: () =>
            Promise.resolve({ data: [...objects].map((name) => ({ name, id: `o-${name}` })), error: null }),
          createSignedUrl: (path: string) => Promise.resolve({ data: { signedUrl: `https://x.supabase.co/s/${path}?t=1` }, error: null }),
          remove: (paths: string[]) => {
            calls.removed.push(...paths);
            return Promise.resolve({ data: [], error: opts.removeError ? new Error("x") : null });
          },
        }),
      },
    }) as unknown as ArtClient;
  return { client, calls, objects };
}

function store(onPut: () => void = () => undefined) {
  const put: { user: string; bytes: Buffer }[] = [];
  const removed: string[] = [];
  const s: ArtStore = {
    put(user, bytes) {
      put.push({ user, bytes });
      onPut();
      return Promise.resolve(u(99));
    },
    remove(user, id) {
      removed.push(`${user}/${id}`);
      return Promise.resolve();
    },
  };
  return { s, put, removed };
}

async function png(): Promise<Buffer> {
  return sharp({ create: { width: 4, height: 4, channels: 3, background: "#123456" } }).png().toBuffer();
}

function upload(body: Uint8Array | string, headers: Record<string, string> = {}): Request {
  const bytes = typeof body === "string" ? Buffer.from(body) : Buffer.from(body);
  return new Request(`${ORIGIN}/api/art`, {
    method: "POST",
    headers: {
      origin: ORIGIN,
      "content-type": "image/png",
      "content-length": String(bytes.length),
      cookie: `__Host-wl_access=${TOKEN}`,
      ...headers,
    },
    body: bytes,
  });
}

const fresh = () => ({ limiter: new RateLimiter(100, 60_000), playerLimiter: new RateLimiter(100, 60_000) });

describe("upload", () => {
  it("re-encodes, stores under the verified session's folder, and answers with a signed URL", async () => {
    const db = fake();
    const st = store();
    const original = await png();
    const res = await handleUpload(upload(original), { env: ENV, client: db.client, store: st.s, ...fresh() });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = (await res.json()) as { picture: { id: string; url: string }; width: number };
    expect(body.picture.id).toBe(u(99));
    expect(body.picture.url).toContain(`/s/${ME}/${u(99)}`);
    expect(st.put).toHaveLength(1);
    expect(st.put[0]?.user).toBe(ME);
    expect(st.put[0]?.bytes.equals(original)).toBe(false);
    expect((await sharp((st.put[0] as { bytes: Buffer }).bytes).metadata()).format).toBe("webp");
  });

  it("ignores an owner named in the request", async () => {
    const db = fake();
    const st = store();
    await handleUpload(upload(await png(), { "x-player-id": "22222222-2222-4222-8222-222222222222" }), {
      env: ENV, client: db.client, store: st.s, ...fresh(),
    });
    expect(st.put[0]?.user).toBe(ME);
  });

  it("refuses a body over the cap by its declared length, before reading it", async () => {
    const st = store();
    const req = upload("x", { "content-length": String(MAX_BYTES + 1) });
    const res = await handleUpload(req, { env: ENV, client: fake().client, store: st.s, ...fresh() });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "too-large" });
    expect(req.bodyUsed).toBe(false);
    expect(st.put).toEqual([]);
  });

  it("cuts off a body that is larger than it declared", async () => {
    const st = store();
    const big = Buffer.alloc(MAX_BYTES + 10, 1);
    const res = await handleUpload(upload(big, { "content-length": "10" }), {
      env: ENV, client: fake().client, store: st.s, ...fresh(),
    });
    expect(res.status).toBe(413);
    expect(st.put).toEqual([]);
  });

  it("refuses a missing length", async () => {
    const req = new Request(`${ORIGIN}/api/art`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "image/png", cookie: `__Host-wl_access=${TOKEN}` },
      body: new ReadableStream({
        start(c) {
          c.enqueue(new Uint8Array(4));
          c.close();
        },
      }),
      // @ts-expect-error duplex is required for a streamed body
      duplex: "half",
    });
    const res = await handleUpload(req, { env: ENV, client: fake().client, store: store().s, ...fresh() });
    expect(res.status).toBe(411);
  });

  it.each([
    ["text with an image type", "<html>hi</html>", "image/png"],
    ["an SVG", "<svg/>", "image/svg+xml"],
    ["a GIF", "GIF89a....", "image/gif"],
    ["no type", "x", ""],
  ])("refuses %s", async (_n, body, type) => {
    const st = store();
    const res = await handleUpload(upload(body, { "content-type": type }), {
      env: ENV, client: fake().client, store: st.s, ...fresh(),
    });
    expect(res.status).toBe(415);
    expect(await res.json()).toEqual({ error: "not-image" });
    expect(st.put).toEqual([]);
  });

  it("refuses a picture whose bytes are not the type it names", async () => {
    const res = await handleUpload(upload(await png(), { "content-type": "image/jpeg" }), {
      env: ENV, client: fake().client, store: store().s, ...fresh(),
    });
    expect(res.status).toBe(415);
  });

  it("answers with a fixed word when the encoder throws text of its own", async () => {
    const res = await handleUpload(upload(await png()), {
      env: ENV, client: fake().client, store: store().s, ...fresh(),
      encode: () => Promise.reject(new Error("vips: secret internals")),
    });
    expect(res.status).toBe(502);
    expect(await res.text()).toBe('{"error":"unavailable"}');
  });

  it("holds a player to the picture cap", async () => {
    const st = store();
    const res = await handleUpload(upload(await png()), {
      env: ENV, client: fake({ stored: MAX_PICTURES }).client, store: st.s, ...fresh(),
    });
    expect(res.status).toBe(409);
    expect(st.put).toEqual([]);
  });

  it("takes back an upload that parallel uploads pushed over the cap", async () => {
    const db = fake({ stored: MAX_PICTURES - 1 });
    // Another upload lands between the check and this one's write.
    const st = store(() => {
      db.objects.add(u(98));
      db.objects.add(u(99));
    });
    const res = await handleUpload(upload(await png()), { env: ENV, client: db.client, store: st.s, ...fresh() });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "too-many" });
    expect(st.removed).toEqual([`${ME}/${u(99)}`]);
  });

  it("needs this site's origin, a session and a configured store", async () => {
    const d = { env: ENV, client: fake().client, store: store().s, ...fresh() };
    expect((await handleUpload(upload(await png(), { origin: "https://evil.example" }), d)).status).toBe(403);
    expect((await handleUpload(upload(await png(), { cookie: "__Host-wl_access=wrong.token.val" }), d)).status).toBe(401);
    expect((await handleUpload(upload(await png(), { cookie: "" }), d)).status).toBe(401);
    expect((await handleUpload(upload(await png()), { ...d, store: null })).status).toBe(503);
  });

  it("is rate limited per address and per player", async () => {
    const d = { env: ENV, client: fake().client, store: store().s };
    const byAddress = { ...d, limiter: new RateLimiter(1, 60_000), playerLimiter: new RateLimiter(100, 60_000) };
    expect((await handleUpload(upload(await png()), byAddress)).status).toBe(200);
    expect((await handleUpload(upload(await png()), byAddress)).status).toBe(429);
    const byPlayer = { ...d, limiter: new RateLimiter(100, 60_000), playerLimiter: new RateLimiter(1, 60_000) };
    expect((await handleUpload(upload(await png()), byPlayer)).status).toBe(200);
    expect((await handleUpload(upload(await png()), byPlayer)).status).toBe(429);
  });
});

function json(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: {
      origin: ORIGIN,
      "content-type": "application/json",
      "content-length": String(Buffer.byteLength(JSON.stringify(body))),
      cookie: `__Host-wl_access=${TOKEN}`,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("pin, unpin, remove", () => {
  it("pins by deleting the old row, then inserting under the player's folder", async () => {
    const db = fake();
    const res = await handlePin(
      json("/api/art/pin", { picture: u(1), slot: "background", level: "full", characterId: CHAR }),
      { env: ENV, client: db.client, ...fresh() },
    );
    expect(res.status).toBe(200);
    expect(db.calls.deleted).toBe(1);
    expect(db.calls.inserted).toEqual([
      { slot: "background", level: "full", object_path: `${ME}/${u(1)}`, character_id: CHAR },
    ]);
  });

  it("pins to a faction, and never sends a player id for the row", async () => {
    const db = fake();
    await handlePin(json("/api/art/pin", { picture: u(1), slot: "logo", level: "off", faction: "horde" }), {
      env: ENV, client: db.client, ...fresh(),
    });
    expect(db.calls.inserted[0]).toEqual({ slot: "logo", level: "off", object_path: `${ME}/${u(1)}`, faction: "horde" });
  });

  it.each([
    ["a bad slot", { picture: u(1), slot: "wallpaper", level: "full", faction: "horde" }],
    ["a bad level", { picture: u(1), slot: "logo", level: "max", faction: "horde" }],
    ["no target", { picture: u(1), slot: "logo", level: "full" }],
    ["two targets", { picture: u(1), slot: "logo", level: "full", faction: "horde", characterId: CHAR }],
    ["a path as the picture", { picture: `${ME}/${u(1)}`, slot: "logo", level: "full", faction: "horde" }],
    ["another folder", { picture: "../x", slot: "logo", level: "full", faction: "horde" }],
  ])("refuses %s", async (_n, body) => {
    const db = fake();
    const res = await handlePin(json("/api/art/pin", body), { env: ENV, client: db.client, ...fresh() });
    expect(res.status).toBe(400);
    expect(db.calls.inserted).toEqual([]);
  });

  it("refuses a picture the player does not hold, and a character that is not theirs", async () => {
    const d = { env: ENV, ...fresh() };
    const body = { picture: u(50), slot: "logo", level: "full", faction: "horde" };
    expect((await handlePin(json("/api/art/pin", body), { ...d, client: fake().client })).status).toBe(404);
    const foreign = fake({ pinError: { code: "23503" } });
    const res = await handlePin(json("/api/art/pin", { ...body, picture: u(1) }), { ...d, client: foreign.client });
    expect(res.status).toBe(404);
  });

  it("unpins one slot of one target", async () => {
    const db = fake();
    const res = await handleUnpin(json("/api/art/unpin", { slot: "hero", characterId: CHAR }), {
      env: ENV, client: db.client, ...fresh(),
    });
    expect(res.status).toBe(200);
    expect(db.calls.filters).toEqual([
      ["player_id", ME], ["slot", "hero"], ["character_id", CHAR], ["faction", "null"],
    ]);
  });

  it("removes a picture's pins, then its object", async () => {
    const db = fake();
    const res = await handleRemove(json("/api/art/remove", { picture: u(1) }), { env: ENV, client: db.client, ...fresh() });
    expect(res.status).toBe(200);
    expect(db.calls.removed).toEqual([`${ME}/${u(1)}`]);
    expect(db.calls.filters).toContainEqual(["object_path", `${ME}/${u(1)}`]);
    const failing = fake({ removeError: true });
    expect(
      (await handleRemove(json("/api/art/remove", { picture: u(1) }), { env: ENV, client: failing.client, ...fresh() })).status,
    ).toBe(502);
  });

  it("answers 411 for a JSON body with no length, and never reads a larger one", async () => {
    const d = { env: ENV, client: fake().client, ...fresh() };
    const chunked = new Request(`${ORIGIN}/api/art/remove`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", cookie: `__Host-wl_access=${TOKEN}` },
      body: new ReadableStream({
        start(c) {
          c.enqueue(Buffer.from('{"picture":"x"}'));
          c.close();
        },
      }),
      // @ts-expect-error duplex is required for a streamed body
      duplex: "half",
    });
    expect((await handleRemove(chunked, d)).status).toBe(411);
    const big = json("/api/art/pin", { x: "y".repeat(5000) });
    expect((await handlePin(big, d)).status).toBe(400);
    const liar = json("/api/art/pin", { x: "y".repeat(5000) }, { "content-length": "10" });
    expect((await handlePin(liar, d)).status).toBe(400);
  });

  it("a failed insert after the old pin was deleted is an unavailable answer, not a pinned one", async () => {
    const db = fake({ pinError: { code: "XX000" } });
    const res = await handlePin(json("/api/art/pin", { picture: u(1), slot: "logo", level: "full", faction: "horde" }), {
      env: ENV, client: db.client, ...fresh(),
    });
    expect(res.status).toBe(502);
    expect(db.calls.deleted).toBe(1);
  });

  it("every route needs the site's origin, a JSON body and a session", async () => {
    const d = { env: ENV, client: fake().client, ...fresh() };
    const body = { picture: u(1) };
    expect((await handleRemove(json("/api/art/remove", body, { origin: "https://evil.example" }), d)).status).toBe(403);
    expect((await handleRemove(json("/api/art/remove", body, { "content-type": "text/plain" }), d)).status).toBe(400);
    expect((await handleRemove(json("/api/art/remove", body, { cookie: "" }), d)).status).toBe(401);
  });
});

describe("artView and bannerPicture", () => {
  it("lists the player's pictures with signed URLs, and picks the background pin", async () => {
    const db = fake({ stored: 2 });
    const c = db.client(null, TOKEN);
    const view = await artView(c, ME);
    expect(view.pictures.map((p) => p.id)).toEqual([u(1), u(2)]);
    const pin = (level: "full" | "off") => ({
      pins: [{ slot: "background" as const, picture: u(2), level, characterId: CHAR, faction: null }],
      pictures: view.pictures,
    });
    expect(bannerPicture(pin("full"), CHAR)?.id).toBe(u(2));
    expect(bannerPicture(pin("off"), CHAR)).toBeNull();
    expect(bannerPicture(pin("full"), "other")).toBeNull();
  });
});
