/**
 * The signed-in player's own matches as `/me` and the season view read them
 * (M27-30), from the `matches` and `characters` tables under the player's own
 * session, so row-level security returns only their rows. Server-only.
 *
 * Private: the opponent and killer names come from the row's summary and are
 * shown to the uploader alone (ADR-0050 decision 7). The packet names no
 * killer's class, so the summary's `killed_by` stays empty; `deaths` holds
 * each death, with a class only where the same match's opponents name one for
 * that killer.
 */

import "server-only";

import type { SupabaseConfig } from "./data";
import { buildHistory, type History } from "./history";
import { liveRecapFromRow } from "./live";
import { playerSession, rowsOf, type Answer, type AuthClient, type PlayerDeps } from "./player";
import type { ClassRecord, ClassToken, MatchSummary, OpponentRecord } from "./types";
import { classToken } from "./validate";

export interface MatchQuery extends PromiseLike<Answer> {
  eq(column: string, value: string): MatchQuery;
  order(column: string, options: { ascending: boolean }): MatchQuery;
  range(from: number, to: number): MatchQuery;
}

/** The part of the database client the history calls, so a test can stand in. */
export interface HistoryClient extends AuthClient {
  from(table: "matches" | "characters"): { select(columns: string): MatchQuery };
}

/** The row's typed figures, and of the private summary only the opponents and the killers. */
const COLUMNS =
  "id,character_id,match_id,map_name,bracket,level,started_at,duration_seconds,result,status," +
  "damage,healing,killing_blows,deaths,classes,opponents:summary->opponents,killers:summary->killers";

const PAGE = 500;
const PAGES = 20;

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

function opponents(v: unknown): OpponentRecord[] {
  return list(v).flatMap((o) => {
    const name = text(o.name);
    const kills = count(o.wins);
    const deaths = count(o.losses);
    if (name === null || kills === null || deaths === null) return [];
    return [{ name, realm: "", class: classToken(text(o.class_name)), kills, deaths }];
  });
}

function classes(v: unknown): ClassRecord[] {
  return list(v).flatMap((c) => {
    const token = classToken(text(c.class_name));
    const kills = count(c.wins);
    const deaths = count(c.losses);
    return token === null || kills === null || deaths === null ? [] : [{ class: token, kills, deaths }];
  });
}

/** One death of the player in one match: private to the uploader. */
export interface MatchDeath {
  at_s: number;
  killer: string;
  class: ClassToken | null;
  /** The spell or ability, when the log named one. */
  spell: string | null;
}

function killers(v: unknown, faced: OpponentRecord[]): MatchDeath[] {
  return list(v).flatMap((k) => {
    const killer = text(k.name);
    const at = count(k.at_seconds);
    if (killer === null || at === null) return [];
    return [{ at_s: at, killer, class: faced.find((o) => o.name === killer)?.class ?? null, spell: text(k.spell) }];
  });
}

/** One row as the history's summary, or null when it is not the shape (dropped, never guessed at). */
export function summaryOf(
  row: unknown,
  characters: Map<string, Obj>,
): { summary: MatchSummary; shareId: string; deaths: MatchDeath[] } | null {
  const recap = liveRecapFromRow(row);
  if (recap === null) return null;
  const raw = obj(row);
  const character = characters.get(text(raw.character_id) ?? "");
  const name = text(character?.name);
  if (!character || name === null) return null;
  // The match's own level; null (unknown) is never filled in from the character's.
  const level = count(raw.level);
  const faced = opponents(raw.opponents);
  return {
    shareId: recap.id,
    deaths: killers(raw.killers, faced),
    summary: {
      schema_version: 1,
      match_id: recap.match_id,
      status: recap.status,
      map: recap.map,
      bracket: recap.bracket ?? (count(raw.level) !== null ? `Level ${String(raw.level)}` : "Bracket unknown"),
      result: recap.result,
      started_at: recap.started_at,
      duration_s: recap.duration_s,
      player: {
        name,
        realm: text(character.realm) ?? "",
        class: classToken(text(character.class_name)),
        faction: null,
        level,
      },
      stats: recap.stats,
      killed_by: [],
      opponents: faced,
      classes: classes(raw.classes),
    },
  };
}

export type MyHistory =
  | {
      kind: "ok";
      history: History;
      /** Each match's recap id for `/r/`, by match id. */
      shareIds: Record<string, string>;
      /** Each match's deaths by match id. */
      deaths: Record<string, MatchDeath[]>;
      /** The player's own character ids. */
      characterIds: string[];
    }
  | { kind: "signed-out" };

/** The player's matches, newest first; with `characterId`, that character's alone. */
export async function readMyHistory(
  config: SupabaseConfig,
  characterId?: string,
  deps: PlayerDeps<HistoryClient> = {},
): Promise<MyHistory> {
  const session = await playerSession(config, deps);
  if (!session) return { kind: "signed-out" };
  const { db } = session;
  const mine = rowsOf(await db.from("characters").select("id,name,realm,class_name,level"), "characters");
  const characters = new Map(mine.map(obj).map((c) => [text(c.id) ?? "", c]));
  const matches: MatchSummary[] = [];
  const shareIds: Record<string, string> = {};
  const deaths: Record<string, MatchDeath[]> = {};
  // The database answers at most a page at a time.
  for (let page = 0; page < PAGES; page++) {
    let query = db.from("matches").select(COLUMNS);
    if (characterId !== undefined) query = query.eq("character_id", characterId);
    const rows = rowsOf(
      await query
        .order("started_at", { ascending: false })
        .order("id", { ascending: true })
        .range(page * PAGE, (page + 1) * PAGE - 1),
      "matches",
    );
    for (const row of rows) {
      const found = summaryOf(row, characters);
      if (found === null) continue;
      matches.push(found.summary);
      shareIds[found.summary.match_id] = found.shareId;
      deaths[found.summary.match_id] = found.deaths;
    }
    if (rows.length < PAGE) break;
  }
  return { kind: "ok", history: buildHistory(matches), shareIds, deaths, characterIds: [...characters.keys()] };
}
