/**
 * The signed-in home page's reads (M31-17): the player's characters, and for
 * the one played last its readiness and keys, the last match and the last
 * backup. Server-only.
 *
 * Every read is under the player's own session, so row-level security returns
 * only their rows. Each one fails alone: it answers null and the rest of the
 * page stands. Nothing is written and nothing outside the database is asked.
 * A match is read without its summary, so no other player's name is here.
 */

import "server-only";

import type { CharBindsReport } from "@/generated/reports";

import { collectReports, type CharacterResult } from "./characters";
import { supabaseConfig } from "./data";
import { LIVE_COLUMNS, liveRecapFromRow, type LiveRecap } from "./live";
import { readPlanRows, type PlanRecord } from "./planstate";
import { playerSession, rowsOf, type Answer, type AuthClient, type PlayerDeps } from "./player";
import { collectPracticeReports, type Collected } from "./practice-reports";
import type { PageKind } from "./reports";
import { loadRows } from "./reportstore";
import { card, CARD_KINDS, waitingOf, type Base, type ListedCard, type SyncedCard } from "./roster";
import { byLastPlayed } from "./shellstate";

export interface HomeQuery extends PromiseLike<Answer> {
  eq(column: string, value: string): HomeQuery;
  in(column: string, values: readonly string[]): HomeQuery;
  order(column: string, options: { ascending: boolean }): HomeQuery;
  range(from: number, to: number): HomeQuery;
}

/** The part of the database client the page calls, so a test can stand in. */
export interface HomeClient extends AuthClient {
  from(table: "characters" | "bnet_listed" | "reports" | "matches" | "plans"): { select(columns: string): HomeQuery };
}

export interface HomeSession {
  db: HomeClient;
  userId: string;
}

/** This request's player; null for no session, a refused one, or one that could not be checked. */
export async function homeSession(deps: PlayerDeps<HomeClient> = {}): Promise<HomeSession | null> {
  const config = supabaseConfig(deps.env ?? process.env);
  if (!config) return null;
  try {
    const session = await playerSession<HomeClient>(config, deps);
    return session?.userId ? { db: session.db, userId: session.userId } : null;
  } catch {
    return null;
  }
}

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

async function orNull<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

export interface People {
  /** The synced characters, the one played last first (as the menu has them); null when unreadable. */
  synced: Base[] | null;
  /** Listed by Blizzard and not synced; null when unreadable. */
  listed: ListedCard[] | null;
}

export async function readPeople({ db, userId }: HomeSession): Promise<People> {
  const [synced, listed] = await Promise.all([
    orNull(async () => {
      const rows = rowsOf(
        await db
          .from("characters")
          .select("id,name,realm,region,level,class_name,snapshot_at")
          .eq("player_id", userId)
          .order("name", { ascending: true }),
        "characters",
      );
      return byLastPlayed(rows.map(obj)).flatMap((r): Base[] => {
        const id = text(r.id);
        const name = text(r.name);
        if (!id || !name) return [];
        return [
          {
            id,
            name,
            realm: text(r.realm),
            region: text(r.region),
            level: count(r.level),
            classToken: text(r.class_name),
            snapshotAt: text(r.snapshot_at),
          },
        ];
      });
    }),
    orNull(async () => rowsOf(await db.from("bnet_listed").select("region,name").eq("player_id", userId), "bnet_listed")),
  ]);
  const waiting = listed === null ? null : waitingOf(listed, synced ?? []);
  return { synced, listed: waiting?.sort((a, b) => a.name.localeCompare(b.name)) ?? null };
}

/** The report rows behind the banner and the cards, for every synced character in one read. */
export function readCardRows({ db }: HomeSession, characters: Base[]): Promise<unknown[] | null> {
  return orNull(async () =>
    rowsOf(
      await db
        .from("reports")
        .select("character_id,kind,body,synced_at")
        .in("character_id", characters.map((c) => c.id))
        .in("kind", CARD_KINDS),
    ),
  );
}

/** Which kinds of report each character has, without their bodies; null when unreadable. */
export function readHeld({ db }: HomeSession): Promise<{ id: string; kind: string }[] | null> {
  return orNull(async () =>
    rowsOf(await db.from("reports").select("character_id,kind")).flatMap((row) => {
      const id = text(obj(row).character_id);
      const kind = text(obj(row).kind);
      return id && kind ? [{ id, kind }] : [];
    }),
  );
}

const rowsFor = (rows: unknown[], id: string): unknown[] => rows.filter((r) => obj(r).character_id === id);

/** A character's card, as My characters draws it; with no rows, what the character's row says. */
export function cardOf(base: Base, rows: unknown[] | null): SyncedCard {
  return card(base, loadRows(rowsFor(rows ?? [], base.id), CARD_KINDS));
}

export type Reports = Extract<CharacterResult, { kind: "ok" }>;

/** The character page's reports out of `rows`. */
export function reportsOf(id: string, rows: unknown[]): Reports {
  return { kind: "ok", id, ...collectReports(rowsFor(rows, id)) };
}

function readReports({ db }: HomeSession, id: string, kinds: readonly PageKind[]): Promise<Reports | null> {
  return orNull(async () =>
    reportsOf(
      id,
      rowsOf(await db.from("reports").select("character_id,kind,schema_version,body,synced_at").eq("character_id", id).in("kind", kinds)),
    ),
  );
}

export const readTwink = (session: HomeSession, id: string): Promise<Reports | null> =>
  readReports(session, id, ["char twink"]);

export interface Keys {
  reports: Reports;
  /** `char binds`, the keys the game held; null when not sent or of another shape, as on the keys page. */
  record: CharBindsReport | null;
}

/** What the keys page works "Fix first" out from, in one read. */
export function readKeys({ db }: HomeSession, id: string): Promise<Keys | null> {
  return orNull(async () => {
    const rows = rowsOf(
      await db
        .from("reports")
        .select("character_id,kind,schema_version,body,synced_at")
        .eq("character_id", id)
        .in("kind", ["binds list", "char binds", "binds coach", "macros list", "macros check", "char spells", "char gear"]),
    );
    const binds = loadRows(rows, ["char binds"], { "char binds": (body) => Array.isArray(body.keys) });
    return { reports: reportsOf(id, rows), record: binds["char binds"].report };
  });
}

export type LastMatch = { match: LiveRecap; characterId: string } | { match: null };

/** How many of the newest rows are tried for one that reads as a match. */
const NEWEST = 20;

/** The newest match, in the Matches page's order, past any row that is not a match's shape. */
export function readLastMatch({ db }: HomeSession): Promise<LastMatch | null> {
  return orNull(async (): Promise<LastMatch> => {
    const rows = rowsOf(
      await db
        .from("matches")
        .select(`${LIVE_COLUMNS},character_id`)
        .order("started_at", { ascending: false })
        .order("id", { ascending: true })
        .range(0, NEWEST - 1),
      "matches",
    );
    for (const row of rows) {
      const match = liveRecapFromRow(row);
      const characterId = text(obj(row).character_id);
      if (match && characterId) return { match, characterId };
    }
    // Rows, none of them a match's shape, are not "no match".
    if (rows.length) throw new Error("matches: no row of the known shape");
    return { match: null };
  });
}

export interface Backups {
  /** The newest list the computer sent, and whether it could be read. */
  practice: Collected;
  /** The buttons pressed lately; none when unreadable. */
  plans: PlanRecord[];
}

export function readBackups({ db }: HomeSession): Promise<Backups | null> {
  return orNull(async () => {
    const [rows, plans] = await Promise.all([
      db.from("reports").select("character_id,kind,schema_version,body,synced_at").in("kind", ["snap list"]),
      orNull(async () =>
        readPlanRows(rowsOf(await db.from("plans").select("id, kind, body, status, created_at, decided_at, expires_at, snapshot_id"), "plans")),
      ),
    ]);
    return { practice: collectPracticeReports(rowsOf(rows)), plans: plans ?? [] };
  });
}
