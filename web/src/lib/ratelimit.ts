/**
 * A plain in-memory rate limit for the lookup (M26-10): a fixed window per
 * client address. Each server instance keeps its own counts, which is enough
 * to stop one visitor from spending the site's Blizzard quota; it is not a
 * defence against a distributed flood (Vercel's own protections are).
 */

import { isIP } from "node:net";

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

/** An address as a limit key: IPv4 whole, IPv6 by its /64 (one host holds a whole /64). */
export function addressKey(value: string): string | null {
  const ip = value.trim();
  const kind = isIP(ip);
  if (kind === 4) return ip;
  if (kind !== 6) return null;
  // An IPv4-mapped address (::ffff:a.b.c.d) is keyed as its IPv4 address.
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped?.[1] && isIP(mapped[1]) === 4) return mapped[1];
  return `${ipv6Groups(ip).slice(0, 4).join(":")}::/64`;
}

/** An IPv6 address's eight groups, expanded and lowercased (a trailing IPv4 part as two groups). */
function ipv6Groups(ip: string): string[] {
  let text = ip.toLowerCase().split("%")[0] ?? "";
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  if (v4?.[1]) {
    const [a = 0, b = 0, c = 0, d = 0] = v4[1].split(".").map(Number);
    text = text.slice(0, -v4[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = "", tail] = text.split("::");
  const left = head ? head.split(":") : [];
  const right = tail !== undefined && tail !== "" ? tail.split(":") : [];
  const fill = tail === undefined ? [] : Array<string>(8 - left.length - right.length).fill("0");
  return [...left, ...fill, ...right].map((g) => (g.replace(/^0+(?=.)/, "") || "0"));
}

/**
 * The client's limit key from the request headers: `x-real-ip` (which Vercel
 * sets to the connecting client and a client cannot forge), else the first
 * `x-forwarded-for` entry that is an address. A value that is not an IP
 * address is passed over to the next one, never used; with none, one shared
 * "unknown" bucket. Checked with `node:net`'s `isIP`.
 */
export function clientKey(headers: { get(name: string): string | null }): string {
  const real = headers.get("x-real-ip");
  if (real !== null) {
    const key = addressKey(real);
    if (key !== null) return key;
  }
  for (const entry of (headers.get("x-forwarded-for") ?? "").split(",").slice(0, 16)) {
    const key = addressKey(entry);
    if (key !== null) return key;
  }
  return "unknown";
}

/** The lookup's limit: 10 lookups a minute per address, shared by the page and the route. */
export const lookupLimiter = new RateLimiter(10, 60_000);

/**
 * Uncached Blizzard lookups for a player's own listed characters (M30-01):
 * a page of twelve is one view, so this allows more than `lookupLimiter`.
 */
export const listedLimiter = new RateLimiter(60, 60_000);
