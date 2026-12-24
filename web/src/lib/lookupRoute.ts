/**
 * `GET /api/lookup?region=…&name=…&realm=…` (M26-10): the lookup as JSON.
 * The route file only calls this, so the unit tests can give it a request,
 * an environment, a stand-in `fetch` and their own limiter.
 *
 * Answers, each with `Cache-Control: private, no-store` and the site's own words
 * (Blizzard's are never passed on):
 * - 400 `invalid`: a field failed the check; nothing was asked.
 * - 503 `not-configured`: no API client in the environment.
 * - 429 `rate-limited`, with `Retry-After`.
 * - 404 `not-found`, 503 `busy`, 502 `unavailable`: Blizzard's outcomes.
 * - 200: the character as `lookupView` reads it, with when it was fetched
 *   and the source credited.
 */

import { lookupCharacter, lookupCredentials, OUTCOME_WORDS, parseLookup, type LookupDeps } from "./blizzard";
import { clientKey, lookupLimiter, type RateLimiter } from "./ratelimit";

export interface RouteDeps extends LookupDeps {
  limiter?: RateLimiter;
}

const STATUS = { "not-configured": 503, "not-found": 404, busy: 503, unavailable: 502 } as const;

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store", ...extra },
  });
}

export async function handleLookup(request: Request, deps: RouteDeps = {}): Promise<Response> {
  const url = new URL(request.url);
  const params = url.searchParams;
  for (const key of params.keys()) {
    if (key !== "region" && key !== "name" && key !== "realm") {
      return json(400, { error: "invalid", field: null, message: "Only region, name and realm are accepted." });
    }
  }
  const parsed = parseLookup({
    region: params.get("region") ?? undefined,
    name: params.get("name") ?? undefined,
    realm: params.get("realm") ?? undefined,
  });
  if (!parsed.ok) return json(400, { error: "invalid", field: parsed.field, message: parsed.message });
  const env = deps.env ?? process.env;
  if (lookupCredentials(env) === null) {
    return json(503, { error: "not-configured", message: OUTCOME_WORDS["not-configured"] });
  }
  const limit = (deps.limiter ?? lookupLimiter).take(clientKey(request.headers), (deps.now?.() ?? new Date()).getTime());
  if (!limit.ok) {
    return json(
      429,
      { error: "rate-limited", message: "Too many lookups from this address. Try again in a minute." },
      { "Retry-After": String(limit.retryAfter) },
    );
  }
  const result = await lookupCharacter(parsed.query, { ...deps, env });
  if (result.status !== "ok") {
    return json(STATUS[result.status], { error: result.status, message: OUTCOME_WORDS[result.status] });
  }
  return json(200, {
    character: result.view,
    fetched_at: result.view.fetchedAt,
    cached: result.cached,
    source: "Blizzard Entertainment's profile API",
  });
}
