/**
 * Item search through Blizzard's Game Data API (M27-25). Server-only, and the
 * lookup client's own parts: the same credentials, token, host-per-region,
 * size-capped reader and fixed outcomes (`blizzard.ts`). Blizzard's words are
 * never passed on, and no address in an answer is followed.
 *
 * - **Cache at most 30 days** (Blizzard's API terms): answers stay in this
 *   server's memory for `CACHE_TTL_MS` (one day) and the cache refuses a
 *   longer life. Every answer shows when it was fetched.
 * - **Credit.** The page names Blizzard Entertainment's Game Data API as the
 *   source (`GAMEDATA_CREDIT`).
 * - **Missing is missing.** A field Blizzard did not return is null.
 *
 * Tests never reach Blizzard (ADR-0012): `fetch` is injected, and the answers
 * are the constructed ones in `fixtures/blizzard/`.
 */

import {
  API_HOST,
  ask,
  CACHE_MAX_MS,
  CACHE_TTL_MS,
  discard,
  getToken,
  LOCALE,
  lookupCredentials,
  outcomeOf,
  readJson,
  rec,
  REGIONS,
  resetToken,
  text,
  Upstream,
  whole,
  type Fetch,
  type LookupRegion,
} from "./blizzard";
import { LINKS, wowheadItem } from "./links";
import { copySafe } from "./safetext";

export const GAMEDATA_CREDIT = "Item data: Blizzard Entertainment's Game Data API.";
export const ITEM_RESULTS = 20;

/**
 * The Game Data API's static namespace for a region, derived from the profile
 * one in `bnet_games.toml`. **[verify]**: `static-forever-{region}` is from the
 * community forum notes `bnet_games.toml` cites, and Blizzard documents none
 * of it. The item search path and the answer's shape (`results[].data`) are
 * from Blizzard's documentation of retail, **[verify]** for Forever. The owner's
 * `@live` check is in `fixtures/blizzard/README.md` (one real search); until it is run a wrong namespace
 * shows as `unknown-api`, with its own words.
 */
export function staticNamespace(region: string): string {
  return LINKS.bnet.namespace.replace(/^profile-/, "static-").replace("{region}", region);
}

export interface ItemQuery {
  region: LookupRegion;
  text: string;
}

export type ItemParsed = { ok: true; query: ItemQuery } | { ok: false; message: string };

/** Region (one of four words) and 2 to 60 characters of item name on one line. */
export function parseItemSearch(input: { region?: unknown; text?: unknown }): ItemParsed {
  const region = typeof input.region === "string" ? input.region.trim().toLowerCase() : "us";
  if (!(REGIONS as readonly string[]).includes(region)) return { ok: false, message: "Pick a region: US, EU, KR or TW." };
  const words = typeof input.text === "string" ? input.text.normalize("NFC").trim() : "";
  if (words.length < 2 || words.length > 60 || !copySafe(words)) {
    return { ok: false, message: "Type 2 to 60 characters of an item's name." };
  }
  return { ok: true, query: { region: region as LookupRegion, text: words } };
}

/** The search address: fixed host, the name as one encoded parameter. */
export function searchUrl(q: ItemQuery): string {
  const locale = LOCALE[q.region];
  const params = new URLSearchParams({
    namespace: staticNamespace(q.region),
    [`name.${locale}`]: q.text,
    orderby: "id",
    _pageSize: String(ITEM_RESULTS),
    _page: "1",
  });
  return `https://${API_HOST[q.region]}/data/wow/search/item?${params.toString()}`;
}

export interface ItemRow {
  id: number;
  name: string | null;
  quality: string | null;
  itemLevel: number | null;
  requiredLevel: number | null;
  itemClass: string | null;
  slot: string | null;
  wowhead: string | null;
}

export interface ItemSearchView {
  region: LookupRegion;
  text: string;
  items: ItemRow[];
  total: number | null;
  fetchedAt: string;
}

/** A name that Blizzard returns as `{ en_US: "…" }`, or as a plain string. */
function localized(v: unknown, locale: string): string | null {
  if (typeof v === "string") return text(v);
  const r = rec(v);
  return text(typeof r[locale] === "string" ? r[locale] : r.en_US);
}

export function itemSearchView(q: ItemQuery, answer: unknown, fetchedAt: string): ItemSearchView {
  const locale = LOCALE[q.region];
  const results = rec(answer).results;
  const items = (Array.isArray(results) ? results : []).slice(0, ITEM_RESULTS).flatMap((row): ItemRow[] => {
    const data = rec(rec(row).data);
    const id = whole(data.id);
    if (id === null || id <= 0) return [];
    const quality = rec(data.quality);
    return [
      {
        id,
        name: localized(data.name, locale),
        quality: localized(quality.name, locale),
        itemLevel: whole(data.level),
        requiredLevel: whole(data.required_level),
        itemClass: localized(rec(data.item_class).name, locale),
        slot: localized(rec(data.inventory_type).name, locale),
        wowhead: wowheadItem(id),
      },
    ];
  });
  return { region: q.region, text: q.text, items, total: whole(rec(answer).resultCount), fetchedAt };
}

export type ItemResult =
  | { status: "ok"; view: ItemSearchView; cached: boolean }
  /** Blizzard did not know the namespace or path: the **[verify]** guess above is wrong. */
  | { status: "not-configured" | "busy" | "unavailable" | "unknown-api" };

export class ItemCache {
  private entries = new Map<string, { view: ItemSearchView; stored: number }>();

  constructor(
    private readonly ttlMs: number = CACHE_TTL_MS,
    private readonly maxEntries = 300,
  ) {
    if (ttlMs > CACHE_MAX_MS) throw new Error("Blizzard's API terms allow at most 30 days of caching");
  }

  static key(q: ItemQuery): string {
    return `${q.region}:${q.text.toLowerCase()}`;
  }

  get(q: ItemQuery, now: number): ItemSearchView | null {
    const k = ItemCache.key(q);
    const e = this.entries.get(k);
    if (!e) return null;
    if (now - e.stored >= this.ttlMs || now < e.stored) {
      this.entries.delete(k);
      return null;
    }
    return e.view;
  }

  set(q: ItemQuery, view: ItemSearchView, now: number): void {
    const k = ItemCache.key(q);
    this.entries.delete(k);
    this.entries.set(k, { view, stored: now });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  get size(): number {
    return this.entries.size;
  }
}

const shared = new ItemCache();

export interface ItemDeps {
  env?: Record<string, string | undefined>;
  fetch?: Fetch;
  now?: () => Date;
  cache?: ItemCache;
}

/** Search items by name: from the cache when fresh, else Blizzard. Never throws. */
export async function searchItems(q: ItemQuery, deps: ItemDeps = {}): Promise<ItemResult> {
  const creds = lookupCredentials(deps.env ?? process.env);
  if (creds === null) return { status: "not-configured" };
  const now = (deps.now ?? (() => new Date()))();
  const cache = deps.cache ?? shared;
  const hit = cache.get(q, now.getTime());
  if (hit) return { status: "ok", view: hit, cached: true };
  const fetchFn = deps.fetch ?? ((url, init) => fetch(url, init));
  try {
    const bearer = await getToken(fetchFn, creds, now.getTime());
    const res = await ask(fetchFn, searchUrl(q), {
      method: "GET",
      headers: { Authorization: `Bearer ${bearer}`, Accept: "application/json" },
    });
    if (res.status !== 200) {
      await discard(res);
      if (res.status === 404 || res.status === 400) return { status: "unknown-api" };
      throw outcomeOf(res.status);
    }
    const view = itemSearchView(q, await readJson(res), now.toISOString());
    cache.set(q, view, now.getTime());
    return { status: "ok", view, cached: false };
  } catch (e) {
    if (e instanceof Upstream) {
      if (e.outcome === "busy") resetToken();
      return { status: e.outcome === "busy" ? "busy" : "unavailable" };
    }
    return { status: "unavailable" };
  }
}
