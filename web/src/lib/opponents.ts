/**
 * The opponent book (M27-07): the player's record against each opponent, for
 * one character. Private to the uploader (ADR-0050 decision 7), so it is
 * server-only and nothing public may import it (tests/unit/opponents.test.ts
 * holds that).
 *
 * Two synced sources, which never count the same death twice:
 *
 * - the matches the companion synced and their `match_opponents` rows (final
 *   matches only, as `/me` counts them): battlegrounds;
 * - the `char pvp` report: the open-world fights (at most the newest 25 are
 *   sent) and the character's own totals, shown as they were sent.
 *
 * With Supabase every read runs under the player's own session, so row-level
 * security returns only their rows. The service key is never used. In the
 * demo the matches are the constructed `fixtures/matches.json` and the report
 * is `fixtures/opponents/char-pvp.json` (also constructed).
 */

import "server-only";

import { cookies } from "next/headers";

import type { CharPvpReport } from "@/generated/reports";

import demoPvp from "../../fixtures/opponents/char-pvp.json";
import { playerClient } from "./account";
import { ACCESS_COOKIE } from "./authRoutes";
import { num, rec, recs, str } from "./character";
import { DEMO_CHARACTER } from "./characters";
import { demoSummaries, supabaseConfig, type SupabaseConfig } from "./data";
import { classByToken } from "./gamenames";
import { getCharacterReports, type StoreClient, type StoreDeps } from "./reportstore";

export interface Opponent {
  name: string;
  classToken: string | null;
  wins: number;
  losses: number;
}

/** One synced battleground, as the book reads it. */
export interface MetMatch {
  map: string;
  started_at: string;
  opponents: Opponent[];
}

/** Killing blows: `kills` are the player's on the opponent, `deaths` theirs on the player. */
export interface Score {
  kills: number;
  deaths: number;
}

export interface Place extends Score {
  map: string;
  matches: number;
}

export interface LastMet {
  at: string;
  /** The battleground, or the open-world zone. */
  where: string | null;
}

export interface BookEntry {
  name: string;
  classToken: string | null;
  total: Score;
  /** Synced battlegrounds they were in. */
  battlegrounds: number;
  battleground: Score;
  /** Open-world fights with them among those `char pvp` sent. */
  openFights: number;
  openWorld: Score;
  places: Place[];
  lastMet: LastMet;
}

export interface ClassRow extends Score {
  classToken: string | null;
  opponents: number;
}

export interface Book {
  entries: BookEntry[];
  byClass: ClassRow[];
  byPlace: Place[];
  /** Synced final battlegrounds read. */
  matches: number;
}

export const OPEN_WORLD = "Open world";

const score = (): Score => ({ kills: 0, deaths: 0 });

function add(to: Score, kills: number, deaths: number): void {
  to.kills += kills;
  to.deaths += deaths;
}

/** The later of two sightings. */
function later(a: LastMet | null, b: LastMet): LastMet {
  return a === null || Date.parse(b.at) > Date.parse(a.at) ? b : a;
}

interface Working {
  name: string;
  classToken: string | null;
  classAt: string;
  battleground: Score;
  battlegrounds: number;
  openWorld: Score;
  openFights: number;
  places: Map<string, Place>;
  lastMet: LastMet | null;
}

const byFought = <T extends Score>(a: T, b: T): number => b.kills + b.deaths - (a.kills + a.deaths);

/** The book from the synced battlegrounds and the open-world fights of `char pvp`. */
export function buildBook(matches: MetMatch[], pvp: CharPvpReport | null): Book {
  const found = new Map<string, Working>();
  const entry = (name: string): Working => {
    let w = found.get(name);
    if (!w) {
      w = {
        name,
        classToken: null,
        classAt: "",
        battleground: score(),
        battlegrounds: 0,
        openWorld: score(),
        openFights: 0,
        places: new Map(),
        lastMet: null,
      };
      found.set(name, w);
    }
    return w;
  };
  const places = new Map<string, Place>();
  const place = (map: Map<string, Place>, name: string): Place => {
    let p = map.get(name);
    if (!p) {
      p = { map: name, matches: 0, ...score() };
      map.set(name, p);
    }
    return p;
  };

  for (const m of matches) {
    const here = place(places, m.map);
    here.matches += 1;
    const seen = new Set<string>();
    for (const o of m.opponents) {
      const w = entry(o.name);
      const mine = place(w.places, m.map);
      if (!seen.has(o.name)) {
        seen.add(o.name);
        w.battlegrounds += 1;
        mine.matches += 1;
      }
      add(w.battleground, o.wins, o.losses);
      add(mine, o.wins, o.losses);
      add(here, o.wins, o.losses);
      // The class of the newest match that names one.
      if (o.classToken && (w.classToken === null || m.started_at > w.classAt)) {
        w.classToken = o.classToken;
        w.classAt = m.started_at;
      }
      w.lastMet = later(w.lastMet, { at: m.started_at, where: m.map });
    }
  }

  for (const raw of recs(pvp?.fights)) {
    const at = num(raw.end) ?? num(raw.at);
    if (at === null) continue;
    const when = new Date(at * 1000);
    if (Number.isNaN(when.getTime())) continue;
    const names = (v: unknown): Set<string> =>
      new Set(Array.isArray(v) ? v.filter((n): n is string => typeof n === "string" && n !== "") : []);
    const killed = names(raw.your_kills);
    const killedBy = names(raw.killed_you);
    for (const name of new Set([...names(raw.foes), ...killed, ...killedBy])) {
      const w = entry(name);
      w.openFights += 1;
      const kills = killed.has(name) ? 1 : 0;
      const deaths = killedBy.has(name) ? 1 : 0;
      add(w.openWorld, kills, deaths);
      w.lastMet = later(w.lastMet, { at: when.toISOString(), where: str(raw.zone) });
    }
  }

  const entries: BookEntry[] = [];
  const classes = new Map<string | null, ClassRow>();
  const openWorld: Place = { map: OPEN_WORLD, matches: 0, ...score() };
  for (const w of found.values()) {
    if (w.lastMet === null) continue;
    const total = {
      kills: w.battleground.kills + w.openWorld.kills,
      deaths: w.battleground.deaths + w.openWorld.deaths,
    };
    add(openWorld, w.openWorld.kills, w.openWorld.deaths);
    const row = classes.get(w.classToken) ?? { classToken: w.classToken, opponents: 0, ...score() };
    row.opponents += 1;
    add(row, total.kills, total.deaths);
    classes.set(w.classToken, row);
    entries.push({
      name: w.name,
      classToken: w.classToken,
      total,
      battlegrounds: w.battlegrounds,
      battleground: w.battleground,
      openFights: w.openFights,
      openWorld: w.openWorld,
      places: [...w.places.values()].sort((a, b) => byFought(a, b) || a.map.localeCompare(b.map)),
      lastMet: w.lastMet,
    });
  }
  entries.sort(
    (a, b) =>
      byFought(a.total, b.total) || Date.parse(b.lastMet.at) - Date.parse(a.lastMet.at) || a.name.localeCompare(b.name),
  );

  const byPlace = [...places.values()].sort((a, b) => b.matches - a.matches || a.map.localeCompare(b.map));
  if (entries.some((e) => e.openFights > 0)) byPlace.push(openWorld);
  return {
    entries,
    byClass: [...classes.values()].sort(
      (a, b) => byFought(a, b) || String(a.classToken).localeCompare(String(b.classToken)),
    ),
    byPlace,
    matches: matches.length,
  };
}

// ─── reading ────────────────────────────────────────────────────────────────

function count(v: unknown): number {
  const n = num(v);
  return n !== null && Number.isInteger(n) && n >= 0 ? n : 0;
}

/** `matches` rows with their embedded `match_opponents`; a row that is not one is left out. */
export function metFromRows(rows: unknown[]): MetMatch[] {
  const out: MetMatch[] = [];
  for (const row of rows) {
    const r = rec(row);
    const map = str(r.map_name);
    const at = str(r.started_at);
    if (map === null || at === null || Number.isNaN(Date.parse(at))) continue;
    const opponents: Opponent[] = [];
    for (const o of recs(r.match_opponents)) {
      const name = str(o.name);
      if (!name) continue;
      opponents.push({
        name,
        classToken: classByToken(str(o.class_name))?.token ?? null,
        wins: count(o.wins),
        losses: count(o.losses),
      });
    }
    out.push({ map, started_at: at, opponents });
  }
  return out;
}

/** The demo's final matches, each opponent keyed `Name-Realm` as the log and the crew book key one. */
function demoMatches(): MetMatch[] {
  return demoSummaries()
    .filter((m) => m.status === "final")
    .map((m) => ({
      map: m.map,
      started_at: m.started_at,
      opponents: m.opponents.map((o) => ({
        name: `${o.name}-${o.realm.replace(/\s+/g, "")}`,
        classToken: o.class,
        wins: o.kills,
        losses: o.deaths,
      })),
    }));
}

interface MatchesQuery extends PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> {
  eq(column: string, value: string): MatchesQuery;
  order(column: string, options: { ascending: boolean }): MatchesQuery;
  range(from: number, to: number): MatchesQuery;
}

/** The part of the database client the book calls, so a test can stand in. */
export interface BookClient {
  from(table: "matches"): { select(columns: string): MatchesQuery };
}

export const MATCH_COLUMNS = "map_name, started_at, match_opponents(name, class_name, wins, losses)";
/** Supabase answers at most 1000 rows a request. */
export const PAGE_ROWS = 1000;
const MAX_PAGES = 10;

async function readMatches(db: BookClient, characterId: string): Promise<{ rows: unknown[]; more: boolean }> {
  const rows: unknown[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await db
      .from("matches")
      .select(MATCH_COLUMNS)
      .eq("character_id", characterId)
      .eq("status", "final")
      .order("started_at", { ascending: false })
      .order("id", { ascending: true })
      .range(page * PAGE_ROWS, (page + 1) * PAGE_ROWS - 1);
    if (error) throw new Error(`matches: ${error.message}`);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE_ROWS) return { rows, more: false };
  }
  return { rows, more: true };
}

export interface BookDeps {
  env?: Record<string, string | undefined>;
  accessToken?: () => Promise<string | undefined>;
  client?: (config: SupabaseConfig, token: string) => StoreClient & BookClient;
}

export type BookResult =
  | {
      kind: "ok";
      book: Book;
      /** The `char pvp` report, null when not synced or not readable. */
      pvp: CharPvpReport | null;
      synced_at: string | null;
      unreadable: boolean;
      /** More synced matches exist than the book reads. */
      more: boolean;
      demo: boolean;
    }
  | { kind: "signed-out" }
  | { kind: "not-found" };

const isPvp = (body: Record<string, unknown>): boolean => Array.isArray(body.matches) && Array.isArray(body.fights);

export async function getOpponentBook(id: string, deps: BookDeps = {}): Promise<BookResult> {
  const env = deps.env ?? process.env;
  const config = supabaseConfig(env);
  // One token and one client for the report and the matches.
  const token = config
    ? deps.accessToken
      ? await deps.accessToken()
      : (await cookies()).get(ACCESS_COOKIE)?.value
    : undefined;
  const make =
    deps.client ??
    ((c: SupabaseConfig, t: string) => {
      const made: unknown = playerClient(c, t);
      return made as StoreClient & BookClient;
    });
  let db: (StoreClient & BookClient) | undefined;
  const storeDeps: StoreDeps<"char pvp"> = {
    env,
    accessToken: () => Promise.resolve(token),
    client: (c, t) => (db = make(c, t)),
    checks: { "char pvp": isPvp },
  };
  // Says signed out, or not found for a character that is not the player's,
  // before any match is asked for.
  const loaded = await getCharacterReports(id, ["char pvp"], storeDeps);
  if (loaded.kind !== "ok") return loaded;
  let { report, synced_at, unreadable } = loaded.reports["char pvp"];

  let matches: MetMatch[] = [];
  let more = false;
  if (db) {
    const read = await readMatches(db, id);
    matches = metFromRows(read.rows);
    more = read.more;
  } else if (id === DEMO_CHARACTER) {
    matches = demoMatches();
    report = demoPvp.body as unknown as CharPvpReport;
    synced_at = demoPvp.synced_at;
    unreadable = false;
  }
  return { kind: "ok", book: buildBook(matches, report), pvp: report, synced_at, unreadable, more, demo: !config };
}
