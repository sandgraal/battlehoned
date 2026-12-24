/**
 * The no-account lookup (M26-10, ADR-0050 decision 4): a visitor gives a
 * region and a character's first and second name, and the server asks
 * Blizzard's profile API for the character's public profile, equipment and
 * portrait. Server-only: the client id and secret come from the environment
 * (`BLIZZARD_CLIENT_ID`, `BLIZZARD_CLIENT_SECRET`, set in Vercel), and never
 * reach a page, a log line or an answer.
 *
 * Rules this module keeps:
 *
 * - **Strict input.** A region is one of four words; each name is 1 to 24
 *   letters (NFC), as the local tool's `bnet.parse_name` accepts. Anything
 *   else is refused before a request is made.
 * - **No SSRF.** The host is fixed by the region (`API_HOST`); the path is
 *   `bnet_games.toml`'s character path with the lowercased, percent-encoded
 *   names; no address from an answer is ever followed. Redirects are errors.
 * - **Blizzard's errors are never echoed.** An upstream answer becomes one of
 *   a few fixed outcomes with this site's own words.
 * - **A field Blizzard does not return is missing, never guessed.** The
 *   mappers read each value from its own field only and say "missing" when
 *   it is absent; Forever's equipment carries no item level (the owner's
 *   saved fetches of 2026-12-08, `bnet.BnetItem`), so none is shown.
 * - **Cache at most 30 days** (Blizzard's API terms): answers are kept in
 *   this server's memory for `CACHE_TTL_MS`, and every answer shows when it
 *   was fetched.
 *
 * Tests never reach Blizzard (ADR-0012): `fetch` is injected, and the
 * answers are the constructed ones in `fixtures/blizzard/`.
 */

import { quality, type Quality } from "./character";
import { profileNamespace, profilePath, wowheadItem } from "./links";
import { visible } from "./safetext";

export const REGIONS = ["us", "eu", "kr", "tw"] as const;
export type LookupRegion = (typeof REGIONS)[number];

export const API_HOST: Record<LookupRegion, string> = {
  us: "us.api.blizzard.com",
  eu: "eu.api.blizzard.com",
  kr: "kr.api.blizzard.com",
  tw: "tw.api.blizzard.com",
};
export const LOCALE: Record<LookupRegion, string> = { us: "en_US", eu: "en_GB", kr: "ko_KR", tw: "zh_TW" };
export const TOKEN_URL = "https://oauth.battle.net/token";
/** Blizzard's render host: the only host a portrait address may name (ADR-0050 decision 12). */
export const RENDER_HOST = "render.worldofwarcraft.com";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Blizzard's API terms: API data is cached for at most 30 days. */
export const CACHE_MAX_MS = 30 * DAY_MS;
/** How long this server keeps an answer: one day, well inside the terms. */
export const CACHE_TTL_MS = DAY_MS;
const CACHE_MAX_ENTRIES = 500;
export const REPLY_MAX_BYTES = 1024 * 1024;
const TIMEOUT_MS = 10_000;
const NAME_MAX = 24;

// ─── input ───────────────────────────────────────────────────────────────────

export interface LookupQuery {
  region: LookupRegion;
  first: string;
  second: string;
}

export type LookupField = "region" | "name" | "realm";

export type Parsed = { ok: true; query: LookupQuery } | { ok: false; field: LookupField; message: string };

const LETTERS = /^\p{L}{1,24}$/u;

function oneName(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 4 * NAME_MAX) return null;
  const n = value.normalize("NFC").trim();
  return LETTERS.test(n) ? n : null;
}

/**
 * The lookup's three inputs, checked. `name` is the first name and `realm`
 * the second (Forever names a character by both and has no realm in its
 * address; the client reports the second name where retail reports the realm,
 * docs/GLOSSARY.md). A `name` of "First Second" or "First-Second" with no
 * `realm` is read as both.
 */
export function parseLookup(input: { region?: unknown; name?: unknown; realm?: unknown }): Parsed {
  const region = typeof input.region === "string" ? input.region.trim().toLowerCase() : "";
  if (!(REGIONS as readonly string[]).includes(region)) {
    return { ok: false, field: "region", message: "Pick a region: US, EU, KR or TW." };
  }
  let nameIn = input.name;
  let realmIn = input.realm;
  if ((realmIn === undefined || realmIn === "") && typeof nameIn === "string") {
    const parts = nameIn.normalize("NFC").trim().split(/[\s-]/);
    if (parts.length === 2) [nameIn, realmIn] = parts;
  }
  const first = oneName(nameIn);
  if (first === null) {
    return { ok: false, field: "name", message: "The first name is 1 to 24 letters, with no spaces, digits or marks." };
  }
  const second = oneName(realmIn);
  if (second === null) {
    return { ok: false, field: "realm", message: "The second name is 1 to 24 letters, with no spaces, digits or marks." };
  }
  return { ok: true, query: { region: region as LookupRegion, first, second } };
}

/** The address of the character's profile: fixed host, checked names. */
export function profileUrl(q: LookupQuery, part: "" | "/equipment" | "/character-media" = ""): string {
  const slug = (s: string) => encodeURIComponent(s.toLowerCase());
  const params = new URLSearchParams({ namespace: profileNamespace(q.region), locale: LOCALE[q.region] });
  return `https://${API_HOST[q.region]}${profilePath(slug(q.first), slug(q.second))}${part}?${params.toString()}`;
}

// ─── configuration ───────────────────────────────────────────────────────────

export interface Credentials {
  clientId: string;
  secret: string;
}

type Env = Record<string, string | undefined>;

/** The API client from the environment, or null when either half is unset or malformed. */
export function lookupCredentials(env: Env = process.env): Credentials | null {
  const clientId = env.BLIZZARD_CLIENT_ID?.trim() ?? "";
  const secret = env.BLIZZARD_CLIENT_SECRET?.trim() ?? "";
  const ok = /^[A-Za-z0-9._-]{8,128}$/;
  return ok.test(clientId) && ok.test(secret) ? { clientId, secret } : null;
}

// ─── what the page shows ─────────────────────────────────────────────────────

/** One profile figure: its words, its value, or null when Blizzard did not return it. */
export interface ProfileField {
  key: string;
  label: string;
  value: string | null;
}

export interface LookupItem {
  slot: string;
  slotName: string;
  itemId: number | null;
  name: string | null;
  quality: Quality;
  /** Null when Blizzard did not return it (Forever's equipment has none). */
  itemLevel: number | null;
  enchantments: string[];
  wowhead: string | null;
  /**
   * The item's bonus lists (a random suffix is one), or null when Blizzard
   * did not return the field. Readiness (M26-22) scores a random-suffix item
   * only when this names its suffix.
   */
  bonusIds: number[] | null;
}

export interface LookupView {
  region: LookupRegion;
  name: string;
  fields: ProfileField[];
  /** Null when Blizzard returned no equipment. */
  items: LookupItem[] | null;
  /** The profile's level, class id and race id (M26-22, readiness); null when not returned. */
  level: number | null;
  classId: number | null;
  raceId: number | null;
  /** The race's name as Blizzard gave it, for words about a gap. */
  raceName: string | null;
  portrait: string | null;
  /** The words of every field Blizzard did not return, once each. */
  missing: string[];
  fetchedAt: string;
}

export interface Answers {
  profile: unknown;
  /** Null when Blizzard had no equipment (404) or it could not be read. */
  equipment: unknown;
  media: unknown;
}

export function rec(v: unknown): Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** A non-empty string, or an object's `name` string, shown through `visible`, capped; else null. */
export function text(v: unknown): string | null {
  const s = typeof v === "string" ? v : typeof rec(v).name === "string" ? (rec(v).name as string) : null;
  return s ? visible(s.slice(0, 200)) : null;
}

/** A whole number, or an object's whole `value`; else null. */
export function whole(v: unknown): number | null {
  const n = typeof v === "number" ? v : rec(v).value;
  return typeof n === "number" && Number.isSafeInteger(n) ? n : null;
}

function when(ms: unknown): string | null {
  const n = whole(ms);
  if (n === null || n <= 0) return null;
  const d = new Date(n);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** A portrait address on Blizzard's render host with a plain path, else null. */
export function renderUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 500) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.host !== RENDER_HOST || u.username || u.password) return null;
  if (u.search || u.hash || !/^\/[A-Za-z0-9/._-]{1,400}$/.test(u.pathname) || u.pathname.split("/").includes("..")) {
    return null;
  }
  return u.toString() === v ? v : null;
}

const PROFILE_FIELDS: { key: string; label: string; read: (p: Record<string, unknown>) => string | null }[] = [
  { key: "level", label: "Level", read: (p) => (whole(p.level) !== null ? String(whole(p.level)) : null) },
  { key: "race", label: "Race", read: (p) => text(p.race) },
  { key: "class", label: "Class", read: (p) => text(p.character_class) },
  { key: "spec", label: "Specialization", read: (p) => text(p.active_spec) },
  { key: "faction", label: "Faction", read: (p) => text(p.faction) },
  { key: "guild", label: "Guild", read: (p) => text(p.guild) },
  { key: "ruleset", label: "Realm type", read: (p) => text(p.ruleset) },
  {
    key: "average_item_level",
    label: "Average item level",
    read: (p) => (whole(p.average_item_level) !== null ? String(whole(p.average_item_level)) : null),
  },
  {
    key: "equipped_item_level",
    label: "Equipped item level",
    read: (p) => (whole(p.equipped_item_level) !== null ? String(whole(p.equipped_item_level)) : null),
  },
  { key: "last_login", label: "Last logged in", read: (p) => when(p.last_login_timestamp) },
];

function item(row: unknown): LookupItem {
  const r = rec(row);
  const slot = rec(r.slot);
  const id = whole(rec(r.item).id);
  const slotType = typeof slot.type === "string" && /^[A-Z_0-9]{1,32}$/.test(slot.type) ? slot.type : "UNKNOWN";
  return {
    slot: slotType,
    slotName: text(slot) ?? slotType.toLowerCase(),
    itemId: id,
    name: text(r.name),
    // The language-independent `type` ("UNCOMMON"); `name` is in the reply's language.
    quality: quality(typeof rec(r.quality).type === "string" ? (rec(r.quality).type) : null),
    // Forever's replies carry no `level`: shown as missing, never worked out from anything else.
    itemLevel: whole(r.level),
    enchantments: (Array.isArray(r.enchantments) ? r.enchantments : [])
      .map((e) => text(rec(e).display_string))
      .filter((t): t is string => t !== null)
      .slice(0, 8),
    wowhead: wowheadItem(id),
    bonusIds: bonusList(r.bonus_list),
  };
}

/** A reply's `bonus_list`: whole numbers only, at most 32; null when the field is absent or not a list. */
function bonusList(v: unknown): number[] | null {
  if (!Array.isArray(v)) return null;
  return v.filter((n): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0).slice(0, 32);
}

/** An object's whole `id` from 1 up, else null. */
function idOf(v: unknown): number | null {
  const n = rec(v).id;
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Blizzard's answers as the page shows them. Each value is read from its own
 * field; a field that is absent, null or of the wrong type is `null` and its
 * words are listed in `missing`. Nothing is filled in from another field.
 */
export function lookupView(q: LookupQuery, answers: Answers, fetchedAt: string): LookupView {
  const p = rec(answers.profile);
  const missing = new Set<string>();
  const fields = PROFILE_FIELDS.map((f) => {
    const value = f.read(p);
    if (value === null) missing.add(f.label.toLowerCase());
    return { key: f.key, label: f.label, value };
  });
  const rows = rec(answers.equipment).equipped_items;
  const items = Array.isArray(rows) ? rows.slice(0, 64).map(item) : null;
  if (items === null) missing.add("equipment");
  else if (items.some((i) => i.itemLevel === null)) missing.add("item level of each item");
  const assets = rec(answers.media).assets;
  const byKey = new Map(
    (Array.isArray(assets) ? assets : []).map((a) => [rec(a).key, renderUrl(rec(a).value)] as const),
  );
  const portrait = byKey.get("avatar") ?? byKey.get("inset") ?? null;
  if (portrait === null) missing.add("portrait");
  const first = text(p.name) ?? q.first;
  const second = text(p.surname) ?? q.second;
  return {
    region: q.region,
    name: `${first} ${second}`,
    fields,
    items,
    level: whole(p.level),
    classId: idOf(p.character_class),
    raceId: idOf(p.race),
    raceName: text(rec(p.race).name),
    portrait,
    missing: [...missing],
    fetchedAt,
  };
}

// ─── asking ──────────────────────────────────────────────────────────────────

export type LookupResult =
  | { status: "ok"; view: LookupView; cached: boolean }
  | { status: "not-configured" }
  | { status: "not-found" }
  /** Blizzard refused the client or asked us to slow down. */
  | { status: "busy" }
  /** Blizzard could not be reached, or answered with something unreadable. */
  | { status: "unavailable" };

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface LookupDeps {
  env?: Env;
  fetch?: Fetch;
  now?: () => Date;
  cache?: LookupCache;
}

export class Upstream extends Error {
  constructor(readonly outcome: "not-found" | "busy" | "unavailable") {
    super(outcome);
  }
}

/**
 * An answer body as JSON, read as a stream and cancelled as soon as it passes
 * `REPLY_MAX_BYTES`, whatever its Content-Length says (or with none).
 * Anything too large, unreadable or not JSON is `unavailable`.
 */
export async function readJson(res: Response): Promise<unknown> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > REPLY_MAX_BYTES) {
    await res.body?.cancel().catch(() => undefined);
    throw new Upstream("unavailable");
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (res.body) {
    const reader = res.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > REPLY_MAX_BYTES) {
          await reader.cancel().catch(() => undefined);
          throw new Upstream("unavailable");
        }
        chunks.push(value);
      }
    } catch (e) {
      if (e instanceof Upstream) throw e;
      throw new Upstream("unavailable");
    } finally {
      reader.releaseLock();
    }
  }
  const buf = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    buf.set(c, at);
    at += c.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buf)) as unknown;
  } catch {
    throw new Upstream("unavailable");
  }
}

/** Drop an answer's body unread, so its connection is closed. Never throws. */
export async function discard(res: Response): Promise<void> {
  try {
    await res.body?.cancel();
  } catch {
    // already closed or errored: nothing to release
  }
}

export function outcomeOf(status: number): Upstream {
  if (status === 404) return new Upstream("not-found");
  if (status === 401 || status === 403 || status === 429) return new Upstream("busy");
  return new Upstream("unavailable");
}

export async function ask(fetchFn: Fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetchFn(url, {
      ...init,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new Upstream("unavailable");
  }
}

interface Token {
  value: string;
  expires: number;
  clientId: string;
}
let token: Token | null = null;

/** Forget the cached token (tests). */
export function resetToken(): void {
  token = null;
}

export async function getToken(fetchFn: Fetch, creds: Credentials, now: number): Promise<string> {
  if (token && token.clientId === creds.clientId && token.expires > now) return token.value;
  const basic = Buffer.from(`${creds.clientId}:${creds.secret}`, "utf-8").toString("base64");
  const res = await ask(fetchFn, TOKEN_URL, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (res.status !== 200) {
    await discard(res);
    throw res.status === 404 ? new Upstream("unavailable") : outcomeOf(res.status);
  }
  const body = rec(await readJson(res));
  const value = body.access_token;
  if (typeof value !== "string" || !/^[A-Za-z0-9._~+/=-]{8,4096}$/.test(value)) throw new Upstream("unavailable");
  const life = whole(body.expires_in) ?? 0;
  // Kept a minute short of its life, and never past a day.
  token = { value, clientId: creds.clientId, expires: now + Math.min(Math.max(life - 60, 0), 86_400) * 1000 };
  return value;
}

// ─── the cache ───────────────────────────────────────────────────────────────

export class LookupCache {
  private entries = new Map<string, { view: LookupView; stored: number }>();

  constructor(
    private readonly ttlMs: number = CACHE_TTL_MS,
    private readonly maxEntries: number = CACHE_MAX_ENTRIES,
  ) {
    if (ttlMs > CACHE_MAX_MS) throw new Error("Blizzard's API terms allow at most 30 days of caching");
  }

  static key(q: LookupQuery): string {
    return `${q.region}:${q.first.toLowerCase()}:${q.second.toLowerCase()}`;
  }

  get(q: LookupQuery, now: number): LookupView | null {
    const k = LookupCache.key(q);
    const e = this.entries.get(k);
    if (!e) return null;
    if (now - e.stored >= this.ttlMs || now < e.stored) {
      this.entries.delete(k);
      return null;
    }
    return e.view;
  }

  set(q: LookupQuery, view: LookupView, now: number): void {
    const k = LookupCache.key(q);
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

const sharedCache = new LookupCache();

/** Whether this server already holds a fresh answer for the character (a lookup then asks Blizzard nothing). */
export function isCached(q: LookupQuery, now: number = Date.now()): boolean {
  return sharedCache.get(q, now) !== null;
}

/** A fresh answer this server already holds, or null. Never asks Blizzard. */
export function cachedLookup(q: LookupQuery, now: number = Date.now()): LookupResult | null {
  const view = sharedCache.get(q, now);
  return view ? { status: "ok", view, cached: true } : null;
}

/**
 * Look a character up: from the cache when it holds a fresh answer, else
 * from Blizzard (a token, then the profile, then the equipment and the
 * portrait). Never throws; every upstream failure is one fixed outcome.
 */
export async function lookupCharacter(q: LookupQuery, deps: LookupDeps = {}): Promise<LookupResult> {
  const creds = lookupCredentials(deps.env ?? process.env);
  if (creds === null) return { status: "not-configured" };
  const now = (deps.now ?? (() => new Date()))();
  const cache = deps.cache ?? sharedCache;
  const hit = cache.get(q, now.getTime());
  if (hit) return { status: "ok", view: hit, cached: true };
  const fetchFn = deps.fetch ?? ((url, init) => fetch(url, init));
  try {
    const bearer = await getToken(fetchFn, creds, now.getTime());
    const headers = { Authorization: `Bearer ${bearer}`, Accept: "application/json" };
    const profileRes = await ask(fetchFn, profileUrl(q), { method: "GET", headers });
    if (profileRes.status !== 200) {
      await discard(profileRes);
      throw outcomeOf(profileRes.status);
    }
    const profile = await readJson(profileRes);
    // The equipment and the portrait are parts: one Blizzard lacks is missing, not an error.
    const part = async (which: "/equipment" | "/character-media"): Promise<unknown> => {
      const res = await ask(fetchFn, profileUrl(q, which), { method: "GET", headers });
      if (res.status !== 200) {
        await discard(res);
        if (res.status === 401 || res.status === 429) throw outcomeOf(res.status);
        return null;
      }
      try {
        return await readJson(res);
      } catch {
        return null;
      }
    };
    const [equipment, media] = await Promise.all([part("/equipment"), part("/character-media")]);
    const view = lookupView(q, { profile, equipment, media }, now.toISOString());
    cache.set(q, view, now.getTime());
    return { status: "ok", view, cached: false };
  } catch (e) {
    if (e instanceof Upstream) {
      if (e.outcome === "busy") token = null;
      return { status: e.outcome };
    }
    return { status: "unavailable" };
  }
}

/** The site's own words for each outcome: never Blizzard's. */
export const OUTCOME_WORDS: Record<Exclude<LookupResult["status"], "ok">, string> = {
  "not-configured":
    "Lookup is not configured on this site yet: it needs a Blizzard API client, which the site's owner has not set up.",
  "not-found":
    "Blizzard has no public profile under this name in this region. A character below level 10 has none, and a new one may take a while to appear.",
  busy: "Blizzard is not answering this site's lookups right now. Try again in a minute.",
  unavailable: "Blizzard's API could not be reached or did not answer in a way this site reads. Try again later.",
};
