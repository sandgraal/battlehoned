import type { AiRuntimeConfig, AiSecrets } from "./env";

/**
 * Per-identity rate limiting for the AI server routes (plan §8: "per-IP and
 * per-user rate limits (Upstash)").
 *
 * The routes call one {@link RateLimiter} with a key that is already a hash
 * (an IP fingerprint from `logging.ts`) or an opaque user id — never a raw
 * address. Two implementations satisfy the interface:
 *
 * - {@link UpstashRateLimiter}: a fixed-window counter in Upstash Redis over
 *   its REST API. The `fetch` transport is injected so the counter can be
 *   exercised in tests against a recorded response with no live call.
 * - {@link InMemoryRateLimiter}: a per-process fixed-window counter for local
 *   development and tests. It does not survive a restart and is not shared
 *   across instances, so {@link createRateLimiter} only chooses it when Upstash
 *   is not configured.
 */

/** The outcome of one rate-limit check. */
export interface RateLimitResult {
  /** Whether this request is allowed. */
  readonly success: boolean;
  /** The window's request ceiling. */
  readonly limit: number;
  /** Requests remaining in the current window (never negative). */
  readonly remaining: number;
  /** Epoch milliseconds when the current window resets. */
  readonly reset: number;
}

/** A limiter the routes call once per request with a hashed identity key. */
export interface RateLimiter {
  limit(key: string): Promise<RateLimitResult>;
}

/** A monotonic-ish clock, injectable so tests control window boundaries. */
export type Clock = () => number;

const REDIS_KEY_PREFIX = "gse-ai:rl";

/** The fixed-window bucket a timestamp falls in, and when that bucket resets. */
function windowFor(now: number, windowMs: number): { index: number; reset: number } {
  const index = Math.floor(now / windowMs);
  return { index, reset: (index + 1) * windowMs };
}

/** A rate-limit key for an authenticated user id (opaque; never PII on its own). */
export function userRateLimitKey(userId: string): string {
  return `user_${userId}`;
}

/**
 * In-process fixed-window limiter. Correct for a single instance; explicitly
 * not durable and not shared, which is why it is the fallback, not the default
 * in production.
 */
export class InMemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, { index: number; count: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: Clock = Date.now,
  ) {}

  async limit(key: string): Promise<RateLimitResult> {
    const { index, reset } = windowFor(this.now(), this.windowMs);
    const bucket = this.buckets.get(key);
    const count = bucket && bucket.index === index ? bucket.count + 1 : 1;
    this.buckets.set(key, { index, count });
    return {
      success: count <= this.max,
      limit: this.max,
      remaining: Math.max(0, this.max - count),
      reset,
    };
  }
}

/** The subset of `fetch` the Upstash limiter needs; injectable for tests. */
export type FetchLike = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/**
 * Fixed-window limiter backed by Upstash Redis over its REST pipeline API.
 *
 * One request runs `INCR bucket` then `PEXPIRE bucket windowMs NX`, so the
 * first hit in a window starts the counter and arms its expiry and later hits
 * only increment. The Upstash token is sent as a bearer credential and is
 * never logged.
 */
export class UpstashRateLimiter implements RateLimiter {
  constructor(
    private readonly options: {
      url: string;
      token: string;
      max: number;
      windowMs: number;
      fetch: FetchLike;
      now?: Clock;
    },
  ) {}

  async limit(key: string): Promise<RateLimitResult> {
    const now = (this.options.now ?? Date.now)();
    const { index, reset } = windowFor(now, this.options.windowMs);
    const bucket = `${REDIS_KEY_PREFIX}:${key}:${index}`;

    const response = await this.options.fetch(`${this.options.url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.options.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", bucket],
        ["PEXPIRE", bucket, String(this.options.windowMs), "NX"],
      ]),
    });

    if (!response.ok) {
      throw new Error(`Upstash rate-limit request failed with status ${response.status}`);
    }

    const payload = (await response.json()) as Array<{ result?: unknown; error?: string }>;
    const incr = payload[0];
    if (!incr || incr.error !== undefined || typeof incr.result !== "number") {
      throw new Error("Upstash rate-limit response was not a valid INCR result");
    }
    const count = incr.result;
    return {
      success: count <= this.options.max,
      limit: this.options.max,
      remaining: Math.max(0, this.options.max - count),
      reset,
    };
  }
}

/**
 * Build the limiter the env selects: Upstash when both its variables are set,
 * otherwise the in-process fallback. `fetch` is injectable so the Upstash path
 * can be tested without a live call; it defaults to the platform `fetch`.
 */
export function createRateLimiter(
  config: AiRuntimeConfig,
  secrets: AiSecrets,
  fetchImpl?: FetchLike,
): RateLimiter {
  const { max, windowMs } = config.rateLimit;
  if (
    config.rateLimitBackend === "upstash" &&
    secrets.upstashRedisRestUrl &&
    secrets.upstashRedisRestToken
  ) {
    const transport = fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
    return new UpstashRateLimiter({
      url: secrets.upstashRedisRestUrl,
      token: secrets.upstashRedisRestToken,
      max,
      windowMs,
      fetch: transport,
    });
  }
  return new InMemoryRateLimiter(max, windowMs);
}
