/**
 * The crew pages' reading and arithmetic (M27-28): the synced `crew` bodies
 * (M27-27) read defensively, the Enemies and Friends sides as `wowlab ui`
 * draws them, the filters, the order and the paging of the table, and the
 * five crew plans.
 *
 * Everything in a crew body is the player's own data and other players'
 * names, notes and guilds: untrusted text, rendered as text through `visible`
 * and never as markup. A body that is not the shape this reads is dropped
 * row by row, never thrown at the page.
 */

import type { CrewFight, CrewMatch, CrewPriceRow } from "@/generated/reports";
import { arr, num, rec, recs, str } from "@/lib/character";
import { copySafe } from "@/lib/safetext";

/** Rows to a page of the table. */
export const PAGE_ROWS = 25;
/** `syncplan.CrewKey`: at most 256 bytes of UTF-8. */
export const MAX_KEY_BYTES = 256;
/** A note is at most 2,000 bytes of UTF-8 (`crewedit.NOTE_MAX_BYTES`, and the database's check). */
export const MAX_NOTE_BYTES = 2000;

/** One player, as the pages read them. Seconds are Unix seconds. */
export interface CrewRow {
  key: string;
  name: string;
  realm: string | null;
  classToken: string | null;
  level: number | null;
  role: string | null;
  guild: string | null;
  rating: "good" | "bad" | null;
  /** The note without the helpful tag. */
  note: string | null;
  /** The note starts with `#helpful`. */
  helpful: boolean;
  inGameList: boolean;
  /** Groups you were in with them. */
  met: number;
  /** The newest of when they were grouped with, fought, or seen by Spy. */
  last: number | null;
  allied: number;
  faced: number;
  worldAllied: number;
  worldFaced: number;
  /** Fights in the record, and your killing blows on them, then theirs on you. */
  fights: number;
  kills: number;
  deaths: number;
  nemesis: boolean;
  rival: boolean;
  kos: boolean;
  spyEnemy: boolean;
  sightings: number;
  spy: SpyView | null;
}

export interface SpyView {
  lastSeen: number | null;
  zone: string | null;
  subZone: string | null;
  sightings: number;
  kos: boolean;
  isEnemy: boolean | null;
  wins: number;
  losses: number;
}

const n0 = (v: unknown): number => num(v) ?? 0;
const nonEmpty = (v: unknown): string | null => {
  const s = str(v);
  return s === null || s === "" ? null : s;
};

function readSpy(v: unknown): SpyView | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const s = rec(v);
  return {
    lastSeen: num(s.last_seen),
    zone: nonEmpty(s.zone),
    subZone: nonEmpty(s.sub_zone),
    sightings: n0(s.sightings),
    kos: s.kos === true,
    isEnemy: typeof s.is_enemy === "boolean" ? s.is_enemy : null,
    wins: n0(s.wins),
    losses: n0(s.losses),
  };
}

/**
 * "Helpful" beside good and bad. The crew book's rating is good or bad only, so
 * the tag is kept at the start of the player's note, where the game's tooltip
 * shows it too.
 */
export const HELPFUL_TAG = "#helpful";
const TAGGED = /^#helpful(?:\s+|$)/;

/** The note as the crew book keeps it, with or without the tag; null for none. */
export function taggedNote(helpful: boolean, note: string | null): string | null {
  if (!helpful) return note || null;
  return note ? `${HELPFUL_TAG} ${note}` : HELPFUL_TAG;
}

/** Whether a key is within the plan's byte cap. */
export function keySized(key: string): boolean {
  return new TextEncoder().encode(key).length <= MAX_KEY_BYTES;
}

/** One `CrewPlayer` of a body, or null for something that is not one (no key). */
export function readPlayer(v: unknown): CrewRow | null {
  const p = rec(v);
  const key = str(p.key);
  if (key === null || key === "" || !keySized(key)) return null;
  const record = rec(p.record);
  const personal = rec(record.personal);
  const spy = readSpy(p.spy);
  const last = [num(p.last), num(p.pvp_last), spy?.lastSeen ?? null].filter((t): t is number => t !== null);
  return {
    key,
    name: str(p.first_name) ?? str(p.game_name) ?? key,
    realm: nonEmpty(p.second_name) ?? nonEmpty(p.realm),
    classToken: nonEmpty(p.class_token),
    level: num(p.level),
    role: nonEmpty(p.role),
    guild: nonEmpty(p.guild),
    rating: p.rating === "good" || p.rating === "bad" ? p.rating : null,
    note: nonEmpty(nonEmpty(p.note)?.replace(TAGGED, "")),
    helpful: TAGGED.test(nonEmpty(p.note) ?? ""),
    inGameList: p.in_game_list === true,
    met: n0(p.met),
    last: last.length ? Math.max(...last) : null,
    allied: n0(p.allied),
    faced: n0(p.faced),
    worldAllied: n0(p.world_allied),
    worldFaced: n0(p.world_faced),
    fights: n0(record.fights),
    kills: n0(personal.kills),
    deaths: n0(personal.deaths),
    nemesis: personal.nemesis === true,
    rival: rec(record.team).rival === true,
    kos: spy?.kos === true,
    spyEnemy: spy?.isEnemy === true,
    sightings: spy?.sightings ?? 0,
    spy,
  };
}

/** The players of a `crew list`, `crew show` or `spy list` body. */
export function readPlayers(body: unknown): CrewRow[] {
  const out: CrewRow[] = [];
  for (const v of arr(rec(body).players)) {
    const p = readPlayer(v);
    if (p) out.push(p);
  }
  return out;
}

// ─── Enemies and Friends (page.js `crewSidesOf`) ─────────────────────────────

/** Fights against you: the record's, else the matches and open-world fights counted. */
export function timesAgainst(p: CrewRow): number {
  return p.fights > 0 ? p.fights : p.faced + p.worldFaced;
}

/** Groups or matches on your side (the larger), and open-world fights beside you. */
export function timesWith(p: CrewRow): number {
  return Math.max(p.met, p.allied) + p.worldAllied;
}

export function isEnemy(p: CrewRow): boolean {
  return timesAgainst(p) > 0 || p.kos || p.spyEnemy;
}

export function isFriend(p: CrewRow): boolean {
  return timesWith(p) > 0;
}

export type Side = "enemies" | "friends";

export interface SideCard {
  side: Side;
  count: number;
  top: CrewRow[];
}

/** The two cards: how many, and the five seen most. */
export function sideCards(rows: readonly CrewRow[]): SideCard[] {
  const enemies = rows.filter(isEnemy);
  const friends = rows.filter(isFriend);
  const by = (f: (p: CrewRow) => number) => (a: CrewRow, b: CrewRow) => f(b) - f(a) || a.key.localeCompare(b.key);
  return [
    { side: "enemies", count: enemies.length, top: [...enemies].sort(by(timesAgainst)).slice(0, 5) },
    { side: "friends", count: friends.length, top: [...friends].sort(by(timesWith)).slice(0, 5) },
  ];
}

// ─── the table ───────────────────────────────────────────────────────────────

export const SORTS = ["last", "name", "fights", "met"] as const;
export const RATINGS = ["", "good", "bad", "helpful", "unrated", "noted"] as const;
export const SIDES = ["", "enemies", "friends"] as const;

export interface CrewQuery {
  /** A part of a name, realm or guild, case-insensitive. */
  q: string;
  side: (typeof SIDES)[number];
  rating: (typeof RATINGS)[number];
  cls: string;
  sort: (typeof SORTS)[number];
  /** 1-based; clamped to the last page by `pageOf`. */
  page: number;
  /** Whose book, a character's id; empty for the newest. */
  book: string;
}

export const SORT_WORDS: Record<CrewQuery["sort"], string> = {
  last: "Last seen",
  name: "Name",
  fights: "Fights against you",
  met: "Groups with you",
};

function one(v: string | string[] | undefined): string {
  return typeof v === "string" ? v : "";
}

/** The `book` of an address: a character's uuid, else empty. */
export function bookOfQuery(sp: Record<string, string | string[] | undefined>): string {
  const b = one(sp.book);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b) ? b : "";
}

/** `?book=…`, or nothing. */
export function bookSearch(book: string): string {
  return book ? `?book=${encodeURIComponent(book)}` : "";
}

/** A query from the address, each part checked; anything else is the default. */
export function parseQuery(sp: Record<string, string | string[] | undefined>): CrewQuery {
  const pick = <T extends string>(v: string, allowed: readonly T[], fallback: T): T =>
    (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  const page = Number(one(sp.page));
  return {
    q: one(sp.q).trim().slice(0, 80),
    side: pick(one(sp.side), SIDES, ""),
    rating: pick(one(sp.rating), RATINGS, ""),
    cls: /^[A-Z]{3,20}$/.test(one(sp.cls)) ? one(sp.cls) : "",
    sort: pick(one(sp.sort), SORTS, "last"),
    page: Number.isInteger(page) && page >= 1 && page <= 100000 ? page : 1,
    book: bookOfQuery(sp),
  };
}

/** The query as an address's search, leaving out each default. */
export function queryString(q: CrewQuery, over: Partial<CrewQuery> = {}): string {
  const all = { ...q, ...over };
  const p = new URLSearchParams();
  if (all.book) p.set("book", all.book);
  if (all.q) p.set("q", all.q);
  if (all.side) p.set("side", all.side);
  if (all.rating) p.set("rating", all.rating);
  if (all.cls) p.set("cls", all.cls);
  if (all.sort !== "last") p.set("sort", all.sort);
  if (all.page > 1) p.set("page", String(all.page));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export interface TablePage {
  rows: CrewRow[];
  /** After the filters, before the paging. */
  matching: number;
  page: number;
  pages: number;
}

function filtered(rows: readonly CrewRow[], q: CrewQuery): CrewRow[] {
  const needle = q.q.toLowerCase();
  return rows.filter((p) => {
    if (needle && ![p.name, p.realm ?? "", p.guild ?? "", p.key].some((t) => t.toLowerCase().includes(needle))) return false;
    if (q.side === "enemies" && !isEnemy(p)) return false;
    if (q.side === "friends" && !isFriend(p)) return false;
    if (q.rating === "good" || q.rating === "bad") {
      if (p.rating !== q.rating) return false;
    } else if (q.rating === "helpful" && !p.helpful) return false;
    else if (q.rating === "unrated" && p.rating !== null) return false;
    else if (q.rating === "noted" && p.note === null) return false;
    if (q.cls && p.classToken?.replace(/[\s_]/g, "").toUpperCase() !== q.cls) return false;
    return true;
  });
}

const byName = (a: CrewRow, b: CrewRow) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key);

/** The rows after the filters, in the chosen order (never mutating `rows`). */
export function ordered(rows: readonly CrewRow[], q: CrewQuery): CrewRow[] {
  const out = filtered(rows, q);
  const by: Record<CrewQuery["sort"], (a: CrewRow, b: CrewRow) => number> = {
    last: (a, b) => (b.last ?? -1) - (a.last ?? -1) || byName(a, b),
    name: byName,
    fights: (a, b) => timesAgainst(b) - timesAgainst(a) || byName(a, b),
    met: (a, b) => timesWith(b) - timesWith(a) || byName(a, b),
  };
  return out.sort(by[q.sort]);
}

/** One page of the filtered, ordered table. A page past the end is the last. */
export function pageOf(rows: readonly CrewRow[], q: CrewQuery): TablePage {
  const all = ordered(rows, q);
  const pages = Math.max(1, Math.ceil(all.length / PAGE_ROWS));
  const page = Math.min(q.page, pages);
  return { rows: all.slice((page - 1) * PAGE_ROWS, page * PAGE_ROWS), matching: all.length, page, pages };
}

/** The class tokens present, for the filter's choices. */
export function classesIn(rows: readonly CrewRow[]): string[] {
  const tokens = new Set<string>();
  for (const p of rows) {
    const t = p.classToken?.replace(/[\s_]/g, "").toUpperCase();
    if (t && /^[A-Z]{3,20}$/.test(t)) tokens.add(t);
  }
  return [...tokens].sort();
}

// ─── the rest of the book ────────────────────────────────────────────────────

export interface CrewLoadedRow {
  character_id: string;
  kind: string;
  subject: string;
  synced_at: string;
  body: Record<string, unknown>;
}

export interface BookList {
  players: CrewRow[];
  syncedAt: string;
  /** What `crew list` said it holds, and what was left out for size. */
  total: number;
  cut: number;
  /** Page numbers that the first page promised and that were not read. */
  missing: number[];
}

export interface ShowView {
  player: CrewRow;
  fights: CrewFight[];
  fightsCut: number;
  syncedAt: string;
}

export interface MatchView {
  at: number;
  map: string | null;
  kind: string;
  won: boolean | null;
  side: "team" | "foes";
}

export interface PriceView {
  itemId: number;
  item: string;
  copper: number | null;
  written: string | null;
  side: "sell" | "buy" | null;
  who: string;
  lastAt: number;
  times: number;
}

export function readFights(v: unknown): CrewFight[] {
  return recs(v).flatMap((f) => {
    const at = num(f.at);
    if (at === null) return [];
    const source = f.source === "match" || f.source === "world" || f.source === "battleground" || f.source === "spy" ? f.source : null;
    if (source === null) return [];
    return [
      {
        source,
        at,
        place: nonEmpty(f.place),
        kills: n0(f.kills),
        deaths: n0(f.deaths),
        team: f.team === "win" || f.team === "loss" ? f.team : null,
      },
    ];
  });
}

export function readShow(body: unknown, syncedAt: string): ShowView | null {
  const b = rec(body);
  const player = readPlayer(b.player);
  if (!player) return null;
  return { player, fights: readFights(b.fights), fightsCut: n0(b.fights_cut), syncedAt };
}

/** The matches of `crew matches` the player is in, newest first. */
export function matchesWith(body: unknown, key: string): MatchView[] {
  const out: MatchView[] = [];
  for (const m of recs(rec(body).matches)) {
    const at = num(m.at);
    if (at === null) continue;
    const team = arr(m.team).includes(key);
    const foes = arr(m.foes).includes(key);
    if (!team && !foes) continue;
    out.push({
      at,
      map: nonEmpty(m.map),
      kind: str(m.kind) ?? "bg",
      won: typeof m.won === "boolean" ? m.won : null,
      side: foes ? "foes" : "team",
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

export type { CrewMatch };

export function readPrices(body: unknown): { rows: PriceView[]; cut: number; linesKept: number } {
  const b = rec(body);
  const rows = recs(b.rows).flatMap((r): PriceView[] => {
    const itemId = num(r.item_id);
    const lastAt = num(r.last_at);
    if (itemId === null || lastAt === null) return [];
    return [
      {
        itemId,
        item: str(r.item_name) ?? `Item ${itemId}`,
        copper: num(r.copper),
        written: nonEmpty(r.written),
        side: r.side === "sell" || r.side === "buy" ? r.side : null,
        who: str(r.who) ?? "",
        lastAt,
        times: n0(r.times),
      },
    ];
  });
  return { rows: rows.sort((a, b) => b.lastAt - a.lastAt), cut: n0(b.cut), linesKept: n0(b.lines_kept) };
}

export type { CrewPriceRow };

/**
 * `crew list` from the loaded rows: the pages of the character whose first
 * page is newest, as many as that page counts. A sync sends only the items
 * that changed, so another page may well be older than the first; the site
 * removes what page 1's `keep` no longer names. A missing page is named, and a
 * page past the count is never read.
 */
export function bookFrom(rows: readonly CrewLoadedRow[]): BookList | null {
  const lists = rows.filter((r) => r.kind === "crew list");
  const firsts = lists.filter((r) => r.subject === "1").sort((a, b) => Date.parse(b.synced_at) - Date.parse(a.synced_at));
  const first = firsts[0];
  if (!first) return null;
  const pages = Math.min(Math.max(1, Math.trunc(n0(first.body.pages)) || 1), 40);
  const mine = lists.filter((r) => r.character_id === first.character_id);
  const players: CrewRow[] = [];
  const missing: number[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= pages; page++) {
    const row = mine.find((r) => r.subject === String(page));
    if (!row) {
      missing.push(page);
      continue;
    }
    for (const p of readPlayers(row.body)) {
      if (seen.has(p.key)) continue;
      seen.add(p.key);
      players.push(p);
    }
  }
  return { players, syncedAt: first.synced_at, total: n0(first.body.total), cut: n0(first.body.cut), missing };
}

/** The newest row of a kind and subject across the player's characters. */
export function newest(rows: readonly CrewLoadedRow[], kind: string, subject = ""): CrewLoadedRow | null {
  let best: CrewLoadedRow | null = null;
  for (const r of rows) {
    if (r.kind !== kind || r.subject !== subject) continue;
    if (best === null || Date.parse(r.synced_at) > Date.parse(best.synced_at)) best = r;
  }
  return best;
}

// ─── words ───────────────────────────────────────────────────────────────────

/** Unix seconds as an ISO time, or null. */
export function isoOf(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0 || seconds > 4e9) return null;
  return new Date(seconds * 1000).toISOString();
}

/** 12345 copper as "1g 23s 45c". */
export function coin(copper: number | null): string {
  if (copper === null || !Number.isFinite(copper) || copper < 0) return "no price";
  const g = Math.floor(copper / 10000);
  const s = Math.floor((copper % 10000) / 100);
  const c = Math.floor(copper % 100);
  return [g ? `${g}g` : "", s ? `${s}s` : "", c || (!g && !s) ? `${c}c` : ""].filter(Boolean).join(" ");
}

/** The site's search for this character on Blizzard, or null without both names. */
export function lookupHref(p: Pick<CrewRow, "name" | "realm">): string | null {
  if (!p.realm || !copySafe(p.name) || !copySafe(p.realm)) return null;
  const q = new URLSearchParams({ q: `${p.name} ${p.realm}`, type: "character" });
  return `/search?${q.toString()}`;
}

/** The address of one player's page. */
export function playerHref(key: string, book = ""): string {
  return `/crew/player/${encodeURIComponent(key)}${bookSearch(book)}`;
}

// ─── the plans ───────────────────────────────────────────────────────────────

/** A plan's body and the local command that does the same, or null when it cannot be carried. */
export interface Asked<B> {
  body: B;
  words: string[];
}

const WL = ["uv", "run", "wowlab", "crew"] as const;

/** Whether a key can be named in a plan: 1 to 256 bytes, nothing a terminal would act on. */
export function keyOk(key: string): boolean {
  return key.length >= 1 && keySized(key) && copySafe(key);
}

export function ratePlan(key: string, rating: "good" | "bad" | null): Asked<{ player: string; rating: "good" | "bad" | null }> | null {
  if (!keyOk(key)) return null;
  return { body: { player: key, rating }, words: [...WL, "rate", "--", key, rating ?? "none"] };
}

/** A note as the plan carries it: 1 to 2,000 bytes on one line, no `|`; null text takes the note away. */
export function noteProblem(text: string): string | null {
  if (text.length < 1) return "Write a note, or take the note away.";
  if (new TextEncoder().encode(text).length > MAX_NOTE_BYTES) return `A note is at most ${MAX_NOTE_BYTES} bytes.`;
  if (text.includes("|")) return "A note holds no | character.";
  if (!copySafe(text)) return "A note is one line of plain text: no control or formatting character.";
  return null;
}

export function notePlan(key: string, text: string | null): Asked<{ player: string; text: string | null }> | null {
  if (!keyOk(key)) return null;
  if (text !== null && noteProblem(text) !== null) return null;
  return { body: { player: key, text }, words: [...WL, "note", "--", key, text ?? ""] };
}

export function forgetPlan(key: string): Asked<{ player: string | null; all: boolean }> | null {
  if (!keyOk(key)) return null;
  return { body: { player: key, all: false }, words: [...WL, "forget", "--", key] };
}

export const FORGET_ALL: Asked<{ player: string | null; all: boolean }> = {
  body: { player: null, all: true },
  words: [...WL, "forget", "--all"],
};
export const SEND: Asked<Record<string, never>> = { body: {}, words: [...WL, "send"] };
export const SYNC: Asked<Record<string, never>> = { body: {}, words: [...WL, "sync"] };
