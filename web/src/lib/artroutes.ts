/**
 * The handlers behind `/api/art` (upload), `/api/art/pin`, `/api/art/unpin`
 * and `/api/art/remove` (M27-06). The route files only call these, so the
 * unit tests hand them a request, an environment and stand-ins.
 *
 * - Every handler takes a POST from this site's own origin, the same check
 *   the account routes make.
 * - The player is the session cookie's verified user id, never anything in
 *   the request. Pins and removals ask as the player, so row-level security
 *   applies; only the upload uses the service role, through `ArtStore`
 *   (`playerstore.ts`), and only after `reencode` has stripped the metadata.
 * - An upload's size is checked from `Content-Length` before the body is read,
 *   and again while it is read, so a body that lies is cut off at the cap.
 * - Every answer is `private, no-store` and carries a fixed error word.
 */

import "server-only";

import {
  MAX_BYTES,
  MAX_PICTURES,
  UUID,
  isFaction,
  isLevel,
  isSlot,
  type ErrorWord,
  type Picture,
  type Target,
} from "@/components/art/model";
import { playerClient } from "./account";
import { kindOfType, pictureIds, reencode, signedPicture, sniff, type ArtClient, type Encoded } from "./art";
import { cookieValue } from "./bnetauth";
import { supabaseConfig, type SupabaseConfig } from "./data";
import { siteOrigin } from "./origin";
import { ACCESS_COOKIE, playerSession } from "./player";
import { artStore } from "./playerstore";
import { clientKey, RateLimiter } from "./ratelimit";

/** Writes one re-encoded picture into the player's folder (service role) and returns its id. */
export interface ArtStore {
  put(userId: string, bytes: Buffer): Promise<string>;
  /** Remove the one object `<userId>/<id>` just written. */
  remove(userId: string, id: string): Promise<void>;
}

/** Ten uploads a minute per address, and thirty an hour per player. */
export const uploadLimiter = new RateLimiter(10, 60_000);
export const uploadPlayerLimiter = new RateLimiter(30, 3_600_000);
/** Sixty pin, unpin and remove calls a minute per address. */
export const pinLimiter = new RateLimiter(60, 60_000);

export interface ArtRouteDeps {
  env?: Record<string, string | undefined>;
  client?: (config: SupabaseConfig, token: string) => ArtClient;
  store?: ArtStore | null;
  limiter?: RateLimiter;
  playerLimiter?: RateLimiter;
  now?: () => Date;
  encode?: (bytes: Uint8Array) => Promise<Encoded | null>;
}

// Every word in `ERROR_WORDS` has a status here; the compiler checks it.
const STATUS: Record<ErrorWord, number> = {
  "signed-out": 401,
  forbidden: 403,
  "not-configured": 503,
  "rate-limited": 429,
  "too-large": 413,
  "length-required": 411,
  "not-image": 415,
  "too-many": 409,
  "bad-request": 400,
  "not-found": 404,
  unavailable: 502,
};

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}

function refuse(word: ErrorWord): Response {
  return reply(STATUS[word], { error: word });
}

interface Ready {
  db: ArtClient;
  userId: string;
}

/** A same-origin POST by a signed-in player, or the refusal. */
async function ownPost(
  request: Request,
  deps: ArtRouteDeps,
  limiter: RateLimiter,
  beforeSession?: () => Response | null,
): Promise<Response | Ready> {
  const env = deps.env ?? process.env;
  const origin = siteOrigin(env, request.headers);
  if (!origin) return refuse("not-configured");
  if (request.headers.get("origin") !== origin) return refuse("forbidden");
  const config = supabaseConfig(env);
  if (!config) return refuse("not-configured");
  const early = beforeSession?.();
  if (early) return early;
  const limit = (deps.limiter ?? limiter).take(clientKey(request.headers), (deps.now?.() ?? new Date()).getTime());
  if (!limit.ok) return refuse("rate-limited");
  const access = cookieValue(request.headers.get("cookie"), ACCESS_COOKIE) ?? undefined;
  let who;
  try {
    who = await playerSession<ArtClient>(config, {
      accessToken: () => Promise.resolve(access),
      client:
        deps.client ??
        ((c, t) => {
          const made: unknown = playerClient(c, t);
          return made as ArtClient;
        }),
    });
  } catch {
    return refuse("unavailable");
  }
  if (!who || who.userId === null || !UUID.test(who.userId)) return refuse("signed-out");
  return { db: who.db, userId: who.userId };
}

/** Read the body, stopping (null) once it passes `max` bytes. */
async function readCapped(request: Request, max: number): Promise<Uint8Array | null> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * Upload one picture: the raw bytes as the body, with the picture's own
 * Content-Type (PNG, JPEG or WebP). Answers `{ picture: { id, url }, width, height }`.
 */
export async function handleUpload(request: Request, deps: ArtRouteDeps = {}): Promise<Response> {
  const sizeCheck = (): Response | null => {
    if (kindOfType(request.headers.get("content-type")) === null) return refuse("not-image");
    const declared = request.headers.get("content-length");
    if (declared === null || !/^\d{1,12}$/.test(declared)) return refuse("length-required");
    return Number(declared) > MAX_BYTES ? refuse("too-large") : null;
  };
  const ready = await ownPost(request, deps, uploadLimiter, sizeCheck);
  if (ready instanceof Response) return ready;
  try {
    const mine = (deps.playerLimiter ?? uploadPlayerLimiter).take(ready.userId, (deps.now?.() ?? new Date()).getTime());
    if (!mine.ok) return refuse("rate-limited");
    const store = deps.store === undefined ? artStore(deps.env ?? process.env) : deps.store;
    if (!store) return refuse("not-configured");
    if ((await pictureIds(ready.db, ready.userId)).length >= MAX_PICTURES) return refuse("too-many");
    const bytes = await readCapped(request, MAX_BYTES);
    if (bytes === null) return refuse("too-large");
    // The first bytes must agree with the declared type.
    if (sniff(bytes) !== kindOfType(request.headers.get("content-type"))) return refuse("not-image");
    const encoded = await (deps.encode ?? reencode)(bytes);
    if (!encoded) return refuse("not-image");
    const id = await store.put(ready.userId, encoded.bytes);
    // Parallel uploads can each pass the check above: count again, and take back this one if over.
    if ((await pictureIds(ready.db, ready.userId)).length > MAX_PICTURES) {
      await store.remove(ready.userId, id);
      return refuse("too-many");
    }
    const picture: Picture | null = await signedPicture(ready.db, ready.userId, id);
    return reply(200, { picture: picture ?? { id, url: "" }, width: encoded.width, height: encoded.height });
  } catch {
    return refuse("unavailable");
  }
}

async function jsonBody(request: Request): Promise<Record<string, unknown> | null | "length"> {
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) return null;
  const declared = request.headers.get("content-length");
  if (declared === null || !/^\d{1,12}$/.test(declared)) return "length";
  if (Number(declared) > 4096) return null;
  try {
    const bytes = await readCapped(request, 4096);
    if (bytes === null) return null;
    const v: unknown = JSON.parse(Buffer.from(bytes).toString("utf8"));
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function targetOf(body: Record<string, unknown>): Target | null {
  const { characterId, faction } = body;
  if (typeof characterId === "string" && faction === undefined && UUID.test(characterId)) return { characterId };
  if (isFaction(faction) && characterId === undefined) return { faction };
  return null;
}

/** The pin rows for one slot of one target, as a filter on a query. */
function forTarget<Q extends { eq(c: string, v: string): Q; is(c: string, v: null): Q }>(
  q: Q,
  userId: string,
  target: Target,
  slot: string,
): Q {
  const base = q.eq("player_id", userId).eq("slot", slot);
  return "characterId" in target
    ? base.eq("character_id", target.characterId).is("faction", null)
    : base.eq("faction", target.faction).is("character_id", null);
}

/** Pin a picture to a slot of a character or a faction (replacing what was there), at a level. */
export async function handlePin(request: Request, deps: ArtRouteDeps = {}): Promise<Response> {
  const ready = await ownPost(request, deps, pinLimiter);
  if (ready instanceof Response) return ready;
  const got = await jsonBody(request);
  if (got === "length") return refuse("length-required");
  const body = got;
  const target = body ? targetOf(body) : null;
  if (!body || !target || !isSlot(body.slot) || !isLevel(body.level)) return refuse("bad-request");
  if (typeof body.picture !== "string" || !UUID.test(body.picture)) return refuse("bad-request");
  const { picture, slot, level } = body;
  try {
    if (!(await pictureIds(ready.db, ready.userId)).includes(picture)) return refuse("not-found");
    // To change a pin the old row goes first: the player may only insert and delete.
    const gone = await forTarget(ready.db.from("art_pins").delete(), ready.userId, target, slot);
    if (gone.error) return refuse("unavailable");
    const row = {
      slot,
      level,
      object_path: `${ready.userId}/${picture}`,
      ...("characterId" in target ? { character_id: target.characterId } : { faction: target.faction }),
    };
    const put = await ready.db.from("art_pins").insert(row);
    if (put.error) return refuse(put.error.code === "23503" ? "not-found" : "unavailable");
    return reply(200, { pinned: true });
  } catch {
    return refuse("unavailable");
  }
}

/** Remove the pin on one slot of a character or a faction. */
export async function handleUnpin(request: Request, deps: ArtRouteDeps = {}): Promise<Response> {
  const ready = await ownPost(request, deps, pinLimiter);
  if (ready instanceof Response) return ready;
  const got = await jsonBody(request);
  if (got === "length") return refuse("length-required");
  const body = got;
  const target = body ? targetOf(body) : null;
  if (!body || !target || !isSlot(body.slot)) return refuse("bad-request");
  try {
    const gone = await forTarget(ready.db.from("art_pins").delete(), ready.userId, target, body.slot);
    return gone.error ? refuse("unavailable") : reply(200, { unpinned: true });
  } catch {
    return refuse("unavailable");
  }
}

/** Delete one of the player's pictures and every pin that named it. */
export async function handleRemove(request: Request, deps: ArtRouteDeps = {}): Promise<Response> {
  const ready = await ownPost(request, deps, pinLimiter);
  if (ready instanceof Response) return ready;
  const got = await jsonBody(request);
  if (got === "length") return refuse("length-required");
  const body = got;
  if (!body || typeof body.picture !== "string" || !UUID.test(body.picture)) return refuse("bad-request");
  const path = `${ready.userId}/${body.picture}`;
  try {
    const pins = await ready.db.from("art_pins").delete().eq("player_id", ready.userId).eq("object_path", path);
    if (pins.error) return refuse("unavailable");
    const r = await ready.db.storage.from("player-art").remove([path]);
    return r.error ? refuse("unavailable") : reply(200, { removed: true });
  } catch {
    return refuse("unavailable");
  }
}
