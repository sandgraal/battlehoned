/**
 * The handlers behind `/api/requests` (M27-24 to M27-26): queue one read
 * request (POST) and read one back (GET `?id=`). The route file only calls
 * these, so the unit tests hand them a request, an environment and a stand-in
 * client.
 *
 * Both ask with the publishable key and the player's own session cookie, so
 * row-level security returns only the player's own rows: never the service
 * key, and the browser holds no token. A POST must come from this site's own
 * origin and carry JSON. Every answer is `private, no-store`.
 */

import "server-only";

import { cookieValue } from "./bnetauth";
import { supabaseConfig, type SupabaseConfig } from "./data";
import { siteOrigin } from "./origin";
import { ACCESS_COOKIE, playerSession, type AuthClient } from "./player";
import { playerClient } from "./account";
import { clientKey, RateLimiter } from "./ratelimit";
import { queueRequest, readRequest, readRequestBody, ARGS_MAX_BYTES, type RequestsClient } from "./requests";

/** Thirty a minute per address (the database allows a player 30 an hour). */
export const requestLimiter = new RateLimiter(30, 60_000);
/** Polls are cheap reads: 120 a minute per address. */
export const pollLimiter = new RateLimiter(120, 60_000);

/** Two share strings and their JSON. */
const BODY_MAX_CHARS = ARGS_MAX_BYTES + 4096;

export interface RequestRouteDeps {
  env?: Record<string, string | undefined>;
  client?: (config: SupabaseConfig, token: string) => AuthClient & RequestsClient;
  limiter?: RateLimiter;
  now?: () => Date;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}

async function session(request: Request, config: SupabaseConfig, deps: RequestRouteDeps) {
  const access = cookieValue(request.headers.get("cookie"), ACCESS_COOKIE) ?? undefined;
  return playerSession<AuthClient & RequestsClient>(config, {
    accessToken: () => Promise.resolve(access),
    client:
      deps.client ??
      ((c, t) => {
        const made: unknown = playerClient(c, t);
        return made as AuthClient & RequestsClient;
      }),
  });
}

export async function handleQueueRequest(request: Request, deps: RequestRouteDeps = {}): Promise<Response> {
  const env = deps.env ?? process.env;
  const origin = siteOrigin(env, request.headers);
  if (!origin) return json(503, { error: "not-configured" });
  if (request.headers.get("origin") !== origin) return json(403, { error: "forbidden" });
  const config = supabaseConfig(env);
  if (!config) return json(503, { error: "not-configured" });
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) {
    return json(415, { error: "not-json" });
  }
  const limit = (deps.limiter ?? requestLimiter).take(clientKey(request.headers), (deps.now?.() ?? new Date()).getTime());
  if (!limit.ok) return json(429, { error: "rate-limited" });
  try {
    const who = await session(request, config, deps);
    if (!who) return json(401, { error: "signed-out" });
    // The declared size first, so an oversize body is never read; the read text is checked too.
    if (Number(request.headers.get("content-length") ?? "0") > BODY_MAX_CHARS * 2) {
      return json(413, { error: "too-large" });
    }
    const text = await request.text();
    if (text.length > BODY_MAX_CHARS) return json(413, { error: "too-large" });
    let posted: unknown;
    try {
      posted = JSON.parse(text);
    } catch {
      return json(400, { error: "bad-request" });
    }
    const read = readRequestBody(posted);
    if (!read) return json(400, { error: "bad-request" });
    const result = await queueRequest(who.db, read);
    const status = { queued: 200, "no-device": 409, "too-many": 429, "signed-out": 401, failed: 502 }[result.kind];
    return json(status, result);
  } catch {
    return json(502, { error: "unavailable" });
  }
}

export async function handleReadRequest(request: Request, deps: RequestRouteDeps = {}): Promise<Response> {
  const env = deps.env ?? process.env;
  const config = supabaseConfig(env);
  if (!config) return json(503, { error: "not-configured" });
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  if ([...params.keys()].some((k) => k !== "id") || id === null) return json(400, { error: "bad-request" });
  const limit = (deps.limiter ?? pollLimiter).take(clientKey(request.headers), (deps.now?.() ?? new Date()).getTime());
  if (!limit.ok) return json(429, { error: "rate-limited" });
  try {
    const who = await session(request, config, deps);
    if (!who) return json(401, { error: "signed-out" });
    const view = await readRequest(who.db, id);
    return view === "failed" ? json(502, { error: "unavailable" }) : json(200, view);
  } catch {
    return json(502, { error: "unavailable" });
  }
}
