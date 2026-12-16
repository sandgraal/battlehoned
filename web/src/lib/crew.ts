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
 * One book is shown at a time: a character's (the sync sends one book a game
 * account, carried by one of its characters). By default the one whose `crew
 * list` page 1 is newest; `wanted` picks another of the player's own.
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
  from(table: "crew_reports" | "characters"): { select(columns: string): Query };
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

/** A character whose book is synced, as the pages name it. */
export interface BookOwner {
  id: string;
  name: string;
  realm: string | null;
}

export interface Owners {
  /** Whose book the page shows; null when no book is synced. */
  shown: BookOwner | null;
  all: BookOwner[];
}

/** What a page reads, with whose book it is; a `null` value is "never synced". */
export type Signed<T> = { kind: "ok"; value: T; owners: Owners } | { kind: "signed-out" };

/** The demo's one constructed character. */
const DEMO_OWNER: BookOwner = { id: "00000000-0000-4000-8000-0000000000d1", name: "Demo Hero", realm: "Demo Realm" };

/** The chosen book: its page 1, its owner, and the rows of a kind of it. */
interface Chosen {
  first: CrewLoadedRow | null;
  owners: Owners;
  /** This book's rows of a kind, by `subject` when given. */
  rows(kind: string, subjects: readonly string[] | null): Promise<CrewLoadedRow[]>;
}

/** Page 1 of every character's book, newest first, one per character. */
function byCharacter(rows: CrewLoadedRow[]): CrewLoadedRow[] {
  const firsts = rows
    .filter((r) => r.kind === "crew list" && r.subject === "1")
    .sort((a, b) => Date.parse(b.synced_at) - Date.parse(a.synced_at));
  const seen = new Set<string>();
  return firsts.filter((r) => (seen.has(r.character_id) ? false : (seen.add(r.character_id), true)));
}

async function choose(deps: CrewDeps, wanted: string | undefined): Promise<Chosen | null> {
  const config = supabaseConfig(deps.env ?? process.env);
  if (!config) {
    const demo = demoRows();
    const first = byCharacter(demo)[0] ?? null;
    return {
      first,
      owners: { shown: first ? DEMO_OWNER : null, all: first ? [DEMO_OWNER] : [] },
      rows: (kind, subjects) =>
        Promise.resolve(demo.filter((r) => r.kind === kind && (subjects === null || subjects.includes(r.subject)))),
    };
  }
  const s = await playerSession<CrewClient>(config, deps);
  if (!s) return null;
  const table = () => s.db.from("crew_reports").select(COLUMNS);
  const firsts = byCharacter(loaded(rowsOf(await table().eq("kind", "crew list").eq("subject", "1"), "crew_reports")));
  const ids = firsts.map((r) => r.character_id);
  const names = ids.length
    ? rowsOf(await s.db.from("characters").select("id, realm, name").in("id", ids), "characters")
    : [];
  const all = firsts.map((r): BookOwner => {
    const found = names.find((n): n is Record<string, unknown> => isRecord(n) && n.id === r.character_id);
    return {
      id: r.character_id,
      name: typeof found?.name === "string" ? found.name : "a character",
      realm: typeof found?.realm === "string" ? found.realm : null,
    };
  });
  const first = firsts.find((r) => r.character_id === wanted) ?? firsts[0] ?? null;
  return {
    first,
    owners: { shown: all.find((o) => o.id === first?.character_id) ?? null, all },
    rows: async (kind, subjects) => {
      if (!first) return [];
      let q = table().eq("kind", kind).eq("character_id", first.character_id);
      if (subjects !== null) q = q.in("subject", subjects);
      return loaded(rowsOf(await q, "crew_reports"));
    },
  };
}

async function bookOf(chosen: Chosen): Promise<BookList | null> {
  const { first } = chosen;
  if (!first) return null;
  const pages = Math.min(Math.max(1, Math.trunc(num(first.body.pages) ?? 1)), 40);
  const rest = Array.from({ length: pages - 1 }, (_, i) => String(i + 2));
  const more = rest.length ? await chosen.rows("crew list", rest) : [];
  return bookFrom([first, ...more]);
}

export async function getBook(deps: CrewDeps = {}, wanted?: string): Promise<Signed<BookList | null>> {
  const chosen = await choose(deps, wanted);
  if (!chosen) return { kind: "signed-out" };
  return { kind: "ok", value: await bookOf(chosen), owners: chosen.owners };
}

export interface PlayerPage {
  /** From `crew show`, or the list's row when the player has no `crew show`. */
  player: CrewRow | null;
  show: ShowView | null;
  matches: MatchView[];
  matchesSyncedAt: string | null;
}

export async function getPlayer(key: string, deps: CrewDeps = {}, wanted?: string): Promise<Signed<PlayerPage>> {
  const chosen = await choose(deps, wanted);
  if (!chosen) return { kind: "signed-out" };
  const showRow = newest(await chosen.rows("crew show", [key]), "crew show", key);
  const show = showRow ? readShow(showRow.body, showRow.synced_at) : null;
  const player = show?.player ?? (await bookOf(chosen))?.players.find((p) => p.key === key) ?? null;
  const m = newest(await chosen.rows("crew matches", null), "crew matches");
  return {
    kind: "ok",
    value: { player, show, matches: m ? matchesWith(m.body, key) : [], matchesSyncedAt: m?.synced_at ?? null },
    owners: chosen.owners,
  };
}

export async function getPrices(
  deps: CrewDeps = {},
  wanted?: string,
): Promise<Signed<{ rows: PriceView[]; cut: number; linesKept: number; syncedAt: string } | null>> {
  const chosen = await choose(deps, wanted);
  if (!chosen) return { kind: "signed-out" };
  const row = newest(await chosen.rows("crew prices", null), "crew prices");
  return { kind: "ok", value: row ? { ...readPrices(row.body), syncedAt: row.synced_at } : null, owners: chosen.owners };
}

export async function getSpy(
  deps: CrewDeps = {},
  wanted?: string,
): Promise<Signed<{ players: CrewRow[]; total: number; cut: number; syncedAt: string } | null>> {
  const chosen = await choose(deps, wanted);
  if (!chosen) return { kind: "signed-out" };
  const row = newest(await chosen.rows("spy list", null), "spy list");
  const b = row ? rec(row.body) : null;
  return {
    kind: "ok",
    value: row && b ? { players: readPlayers(b), total: num(b.total) ?? 0, cut: num(b.cut) ?? 0, syncedAt: row.synced_at } : null,
    owners: chosen.owners,
  };
}
