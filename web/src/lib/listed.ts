/**
 * What Blizzard's public profile says about each character it listed that no
 * computer has synced (M30-01). Server-only in practice: it reuses
 * `lookupCharacter` (one lookup, one cache, one set of outcomes) and adds only
 * the bounds a page view needs:
 *
 * - at most `LISTED_LOOKUP_MAX` characters are looked up per view; the rest
 *   are `skipped` and their own page asks when opened;
 * - at most `LISTED_CONCURRENCY` lookups run at once;
 * - each answer is a promise, so the page renders without waiting on a slow
 *   one, and one character's failure is only its own outcome.
 *
 * The names come only from the player's own `bnet_listed` rows (`getRoster`).
 * Nothing is logged here.
 */

import { isCached, lookupCharacter, parseLookup, type LookupQuery, type LookupResult } from "./blizzard";
import { demoLookup } from "./demoblizzard";
import { supabaseConfig } from "./data";
import { listedLimiter, type RateLimiter } from "./ratelimit";
import type { ListedCard } from "./roster";

export const LISTED_LOOKUP_MAX = 12;
export const LISTED_CONCURRENCY = 4;

export type ListedProfile = LookupResult | { status: "skipped" } | { status: "invalid" } | { status: "rate-limited" };

export type Lookup = (q: LookupQuery) => Promise<LookupResult>;

/** The same key for a card and its answer. */
export function listedKey(card: ListedCard): string {
  return `${card.region}/${card.name.toLowerCase()}`;
}

/** The address of a listed character's own page. */
export function listedHref(card: ListedCard): string {
  return `/characters/listed/${encodeURIComponent(card.region)}/${encodeURIComponent(card.name)}`;
}

/** How long a failed answer is remembered, so a reload does not ask Blizzard again. */
export const MEMO_MS = { "not-found": 5 * 60_000, busy: 60_000, unavailable: 60_000 } as const;
const MEMO_MAX = 500;

/** Failed answers by character, in this server's memory only. */
export class FailureMemo {
  private entries = new Map<string, { result: LookupResult; until: number }>();

  get(key: string, now: number): LookupResult | null {
    const e = this.entries.get(key);
    if (!e) return null;
    if (now >= e.until) {
      this.entries.delete(key);
      return null;
    }
    return e.result;
  }

  set(key: string, result: LookupResult, now: number): void {
    if (result.status !== "not-found" && result.status !== "busy" && result.status !== "unavailable") return;
    this.entries.delete(key);
    this.entries.set(key, { result, until: now + MEMO_MS[result.status] });
    while (this.entries.size > MEMO_MAX) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}

const sharedMemo = new FailureMemo();

export interface GateOptions {
  lookup?: Lookup;
  /** Whether Blizzard is really asked: false in the demo, which has its own constructed answers. */
  live?: boolean;
  /** Who is asking: the limiter's key. */
  key?: string;
  limiter?: RateLimiter;
  memo?: FailureMemo;
  cached?: (q: LookupQuery) => boolean;
  now?: () => number;
}

/**
 * The lookup with this page's bounds: a recent failure is answered from
 * memory, a fresh success from the lookup's cache, and any other lookup
 * (one that asks Blizzard) takes a token from the limiter first.
 */
export function gatedLookup(options: GateOptions = {}): (q: LookupQuery) => Promise<ListedProfile> {
  const live = options.live ?? supabaseConfig(process.env) !== null;
  const lookup = options.lookup ?? (live ? (q: LookupQuery) => lookupCharacter(q) : demoLookup);
  if (!live) return lookup;
  const memo = options.memo ?? sharedMemo;
  const limiter = options.limiter ?? listedLimiter;
  const cached = options.cached ?? ((q: LookupQuery) => isCached(q));
  const clock = options.now ?? Date.now;
  return async (q) => {
    const k = `${q.region}/${q.first.toLowerCase()}/${q.second.toLowerCase()}`;
    const now = clock();
    const remembered = memo.get(k, now);
    if (remembered) return remembered;
    if (!cached(q) && !limiter.take(options.key ?? "unknown", now).ok) return { status: "rate-limited" };
    const result = await lookup(q).catch((): LookupResult => ({ status: "unavailable" }));
    memo.set(k, result, clock());
    return result;
  };
}

/** Run `tasks` at most `limit` at a time; each result is its own promise. */
function limited<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T>[] {
  let running = 0;
  const waiting: (() => void)[] = [];
  const next = () => {
    while (running < limit && waiting.length > 0) {
      running += 1;
      waiting.shift()?.();
    }
  };
  return tasks.map(
    (task) =>
      new Promise<T>((resolve, reject) => {
        waiting.push(() => {
          task()
            .then(resolve, reject)
            .finally(() => {
              running -= 1;
              next();
            });
        });
        next();
      }),
  );
}

export interface ListedOptions extends GateOptions {
  max?: number;
  concurrency?: number;
}

/**
 * One promise per card, keyed by `listedKey`. A promise never rejects: a
 * lookup that throws is `unavailable`.
 */
export function lookupListed(cards: ListedCard[], options: ListedOptions = {}): Map<string, Promise<ListedProfile>> {
  const lookup = gatedLookup(options);
  const max = options.max ?? LISTED_LOOKUP_MAX;
  const out = new Map<string, Promise<ListedProfile>>();
  const tasks: [string, () => Promise<ListedProfile>][] = [];
  cards.forEach((card, i) => {
    const key = listedKey(card);
    if (out.has(key) || tasks.some(([k]) => k === key)) return;
    const parsed = parseLookup({ region: card.region, name: card.name });
    if (!parsed.ok) {
      out.set(key, Promise.resolve({ status: "invalid" }));
    } else if (i >= max) {
      out.set(key, Promise.resolve({ status: "skipped" }));
    } else {
      tasks.push([key, () => lookup(parsed.query).catch((): ListedProfile => ({ status: "unavailable" }))]);
    }
  });
  const results = limited(
    tasks.map(([, t]) => t),
    options.concurrency ?? LISTED_CONCURRENCY,
  );
  tasks.forEach(([key], i) => out.set(key, results[i] as Promise<ListedProfile>));
  return out;
}

/** The words for a listed character Blizzard gave no profile for. */
export const LISTED_WORDS = {
  "not-found":
    "Blizzard shows no public profile for this character yet. A character below level 10 has none, and a new one can take a while to appear.",
  busy: "Blizzard is busy right now. Reload in a minute.",
  unavailable: "Blizzard did not answer. Reload in a minute.",
  "not-configured": "This site cannot ask Blizzard for profiles right now.",
  invalid: "This name could not be looked up.",
  skipped: "Open this character to see its profile.",
  "rate-limited": "Too many lookups just now. Try again shortly.",
} as const;
