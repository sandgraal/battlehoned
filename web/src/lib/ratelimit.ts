/**
 * A plain in-memory rate limit for the lookup (M26-10): a fixed window per
 * client address. Each server instance keeps its own counts, which is enough
 * to stop one visitor from spending the site's Blizzard quota; it is not a
 * defence against a distributed flood (Vercel's own protections are).
 */

export interface RateLimit {
  ok: boolean;
  /** Seconds until the window resets, when refused. */
  retryAfter: number;
}

export class RateLimiter {
  private windows = new Map<string, { start: number; count: number }>();

  constructor(
    readonly limit: number,
    readonly windowMs: number,
    private readonly maxKeys = 10_000,
  ) {}

  take(key: string, now: number): RateLimit {
    const w = this.windows.get(key);
    if (!w || now - w.start >= this.windowMs || now < w.start) {
      this.windows.delete(key);
      this.windows.set(key, { start: now, count: 1 });
      this.prune(now);
      return { ok: true, retryAfter: 0 };
    }
    if (w.count >= this.limit) {
      return { ok: false, retryAfter: Math.max(1, Math.ceil((w.start + this.windowMs - now) / 1000)) };
    }
    w.count += 1;
    return { ok: true, retryAfter: 0 };
  }

  private prune(now: number): void {
    if (this.windows.size <= this.maxKeys) return;
    for (const [k, w] of this.windows) {
      if (now - w.start >= this.windowMs) this.windows.delete(k);
    }
    while (this.windows.size > this.maxKeys) {
      const oldest = this.windows.keys().next().value;
      if (oldest === undefined) break;
      this.windows.delete(oldest);
    }
  }
}

/**
 * The client's address from the request headers: Vercel's `x-forwarded-for`
 * (its first entry is the client), else `x-real-ip`, else one shared
 * "unknown" bucket. Only a plausible address is used as a key.
 */
export function clientKey(headers: { get(name: string): string | null }): string {
  const first = (headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() ?? "";
  const candidate = first || (headers.get("x-real-ip") ?? "").trim();
  return /^[0-9A-Fa-f:.]{2,45}$/.test(candidate) ? candidate : "unknown";
}

/** The lookup's limit: 10 lookups a minute per address, shared by the page and the route. */
export const lookupLimiter = new RateLimiter(10, 60_000);
