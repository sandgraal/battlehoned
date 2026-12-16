/**
 * The crew book's rows (M27-28), server-only and private to their player.
 *
 * - Supabase mode: `crew_reports` (M27-27) under the player's own session
 *   (`playerSession`), so row-level security returns only their rows. The
 *   service key is never used, and no public, share or OG route may import
 *   this (tests/unit/crew-private.test.ts holds that).
 * - Demo mode (no Supabase variables): the constructed rows of
 *   `fixtures/crew/`, labelled as constructed there.
 *
 * Every read is of one character's book: the one whose `crew list` page 1 is
 * newest (the sync sends one book a game account).
 */

import "server-only";

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { bookFrom, matchesWith, newest, readPrices, readPlayers, readShow, type BookList, type CrewLoadedRow, type CrewRow, type MatchView, type PriceView, type ShowView } from "@/components/crew/crew";
import { num, rec } from "./character";
import { supabaseConfig } from "./data";
import { playerSession, rowsOf, type AuthClient, type PlayerDeps, type Query } from "./player";

/** The part of the database client the crew reads call, so a test can stand in. */
export interface CrewClient extends AuthClient {
  from(table: "crew_reports"): { select(columns: string): Query };
}

export type CrewDeps = PlayerDeps<CrewClient>;

const COLUMNS = "character_id, kind, subject, synced_at, body";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function loaded(rows: unknown[]): CrewLoadedRow[] {
  const out: CrewLoadedRow[] = [];
  for (const r of rows) {
    if (!isRecord(r) || !isRecord(r.body)) continue;
    const { character_id, kind, subject, synced_at, body } = r;
    if (typeof kind !== "string" || typeof synced_at !== "string" || Number.isNaN(Date.parse(synced_at))) continue;
    out.push({
      character_id: typeof character_id === "string" ? character_id : "",
      kind,
      subject: typeof subject === "string" ? subject : "",
      synced_at,
      body,
    });
  }
  return out;
}

// ─── demo ───────────────────────────────────────────────────────────────────

function demoRows(): CrewLoadedRow[] {
  const folder = path.join(process.cwd(), "fixtures", "crew");
  const rows = readdirSync(folder)
    .filter((n) => n.endsWith(".json"))
    .sort()
    .map((n) => JSON.parse(readFileSync(path.join(folder, n), "utf8")) as unknown);
  return loaded(rows);
}

// ─── the reads ──────────────────────────────────────────────────────────────

export type Rows = { kind: "ok"; rows: CrewLoadedRow[] } | { kind: "signed-out" };

async function session(deps: CrewDeps) {
  const config = supabaseConfig(deps.env ?? process.env);
  return config ? playerSession<CrewClient>(config, deps) : null;
}

/** The newest page 1 of `crew list`: the character whose book the pages show. */
async function firstPage(deps: CrewDeps) {
  const s = await session(deps);
  if (!s) return null;
  const table = () => s.db.from("crew_reports").select(COLUMNS).eq("kind", "crew list");
  const first = newest(loaded(rowsOf(await table().eq("subject", "1"), "crew_reports")), "crew list", "1");
  return { db: s.db, table, first };
}

/** Page 1, then the other pages it counts, of one character. */
async function listRows(deps: CrewDeps): Promise<Rows> {
  const got = await firstPage(deps);
  if (!got) return { kind: "signed-out" };
  const { table, first } = got;
  if (!first) return { kind: "ok", rows: [] };
  const pages = Math.min(Math.max(1, Math.trunc(num(first.body.pages) ?? 1)), 40);
  const rest = Array.from({ length: pages - 1 }, (_, i) => String(i + 2));
  const more = rest.length
    ? loaded(rowsOf(await table().eq("character_id", first.character_id).in("subject", rest), "crew_reports"))
    : [];
  return { kind: "ok", rows: [first, ...more] };
}

/** One kind of the same character's book, so another character's older copy is never mixed in. */
async function oneKind(kind: string, subject: string | null, deps: CrewDeps): Promise<Rows> {
  const got = await firstPage(deps);
  if (!got) return { kind: "signed-out" };
  const { db, first } = got;
  if (!first) return { kind: "ok", rows: [] };
  let q = db.from("crew_reports").select(COLUMNS).eq("kind", kind).eq("character_id", first.character_id);
  if (subject !== null) q = q.eq("subject", subject);
  return { kind: "ok", rows: loaded(rowsOf(await q, "crew_reports")) };
}

/** What a page reads, with when it was synced; `null` book is "never synced". */
export type Signed<T> = { kind: "ok"; value: T } | { kind: "signed-out" };

const ok = <T>(value: T): Signed<T> => ({ kind: "ok", value });

export async function getBook(deps: CrewDeps = {}): Promise<Signed<BookList | null>> {
  const got = supabaseConfig(deps.env ?? process.env) ? await listRows(deps) : ({ kind: "ok", rows: demoRows() } as Rows);
  return got.kind === "ok" ? ok(bookFrom(got.rows)) : got;
}

export interface PlayerPage {
  /** From `crew show`, or the list's row when the player has no `crew show`. */
  player: CrewRow | null;
  show: ShowView | null;
  matches: MatchView[];
  matchesSyncedAt: string | null;
}

export async function getPlayer(key: string, deps: CrewDeps = {}): Promise<Signed<PlayerPage>> {
  const live = supabaseConfig(deps.env ?? process.env) !== null;
  const shows = live ? await oneKind("crew show", key, deps) : ({ kind: "ok", rows: demoRows() } as Rows);
  if (shows.kind !== "ok") return shows;
  const showRow = newest(shows.rows, "crew show", key);
  const show = showRow ? readShow(showRow.body, showRow.synced_at) : null;
  let player = show?.player ?? null;
  if (!player) {
    const book = await getBook(deps);
    if (book.kind !== "ok") return book;
    player = book.value?.players.find((p) => p.key === key) ?? null;
  }
  const ms = live ? await oneKind("crew matches", null, deps) : shows;
  if (ms.kind !== "ok") return ms;
  const m = newest(ms.rows, "crew matches");
  return ok({ player, show, matches: m ? matchesWith(m.body, key) : [], matchesSyncedAt: m?.synced_at ?? null });
}

export async function getPrices(
  deps: CrewDeps = {},
): Promise<Signed<{ rows: PriceView[]; cut: number; linesKept: number; syncedAt: string } | null>> {
  const got = supabaseConfig(deps.env ?? process.env) ? await oneKind("crew prices", null, deps) : ({ kind: "ok", rows: demoRows() } as Rows);
  if (got.kind !== "ok") return got;
  const row = newest(got.rows, "crew prices");
  return ok(row ? { ...readPrices(row.body), syncedAt: row.synced_at } : null);
}

export async function getSpy(
  deps: CrewDeps = {},
): Promise<Signed<{ players: CrewRow[]; total: number; cut: number; syncedAt: string } | null>> {
  const got = supabaseConfig(deps.env ?? process.env) ? await oneKind("spy list", null, deps) : ({ kind: "ok", rows: demoRows() } as Rows);
  if (got.kind !== "ok") return got;
  const row = newest(got.rows, "spy list");
  if (!row) return ok(null);
  const b = rec(row.body);
  return ok({ players: readPlayers(b), total: num(b.total) ?? 0, cut: num(b.cut) ?? 0, syncedAt: row.synced_at });
}
