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

import { lookupCharacter, parseLookup, type LookupQuery, type LookupResult } from "./blizzard";
import { demoLookup } from "./demoblizzard";
import { supabaseConfig } from "./data";
import type { ListedCard } from "./roster";

export const LISTED_LOOKUP_MAX = 12;
export const LISTED_CONCURRENCY = 4;

export type ListedProfile = LookupResult | { status: "skipped" } | { status: "invalid" };

export type Lookup = (q: LookupQuery) => Promise<LookupResult>;

/** The same key for a card and its answer. */
export function listedKey(card: ListedCard): string {
  return `${card.region}/${card.name.toLowerCase()}`;
}

/** The address of a listed character's own page. */
export function listedHref(card: ListedCard): string {
  return `/characters/listed/${encodeURIComponent(card.region)}/${encodeURIComponent(card.name)}`;
}

/** The lookup for this deployment: the demo's constructed answers, or Blizzard's. */
export function defaultLookup(env: Record<string, string | undefined> = process.env): Lookup {
  return supabaseConfig(env) ? (q) => lookupCharacter(q) : demoLookup;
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

export interface ListedOptions {
  lookup?: Lookup;
  max?: number;
  concurrency?: number;
}

/**
 * One promise per card, keyed by `listedKey`. A promise never rejects: a
 * lookup that throws is `unavailable`.
 */
export function lookupListed(cards: ListedCard[], options: ListedOptions = {}): Map<string, Promise<ListedProfile>> {
  const lookup = options.lookup ?? defaultLookup();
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
      tasks.push([key, async () => lookup(parsed.query).catch((): LookupResult => ({ status: "unavailable" }))]);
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
} as const;
