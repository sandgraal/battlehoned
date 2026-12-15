import type { SupabaseClient } from "@supabase/supabase-js";

import type { ClassToken, MatchResult, MatchSummary, PlayerStats, RecapStatus } from "./types";

/**
 * The live list on `/me` (ADR-0050 decision 2, and its amendment of
 * 2026-12-13): while the page is visible it asks this site's `/api/me/recent`
 * for the signed-in player's newest `matches` rows. A new recap appears within
 * one poll of its sync, marked provisional, and the final one replaces it in
 * place when it lands (the companion's `sync_ingest` upserts on
 * `(player_id, match_id)`).
 *
 * The route reads the session cookie and asks the database as the player, so
 * row-level security returns only their rows, and the browser holds no token
 * (M27-30). In demo mode, or signed out, nothing is asked.
 */

/** The player's own character, as the server-rendered list names it. */
export interface LivePlayer {
  name: string;
  class: ClassToken | null;
}

/**
 * A recap in the Recent matches list on `/me`: seeded from the server-rendered
 * history, then kept current by the live push. The row's own figures, nothing
 * private.
 */
export interface LiveRecap {
  /** The row's random share id: `/r/<id>`. */
  id: string;
  /** The packet's stable match id; provisional and final share it. */
  match_id: string;
  status: RecapStatus;
  map: string;
  bracket: string | null;
  result: MatchResult;
  started_at: string;
  duration_s: number;
  stats: PlayerStats;
  /**
   * The character, when the server-rendered history named it. A Realtime row
   * does not (the panel never reads the private summary), so a live
   * replacement keeps the name the list already showed.
   */
  player: LivePlayer | null;
}

/** One change to a row, reduced to what the handler reads. */
export interface MatchChange {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: unknown;
  old: unknown;
}

/** What the page says about the connection. */
export type LiveState = "connecting" | "live" | "reconnecting" | "signed-out";

/** Why nothing is asked. */
export type LiveOffReason = "demo" | "signed-out";

/** What `/me` hands the live panel. It says whether to poll, and carries nothing of the session. */
export type LiveSetup = { kind: "off"; reason: LiveOffReason } | { kind: "on" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS: readonly RecapStatus[] = ["provisional", "final"];
const RESULT: readonly MatchResult[] = ["win", "loss", "draw", "unknown"];

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(o: Obj, key: string): string | null {
  const v = o[key];
  return typeof v === "string" ? v : null;
}

/** A non-negative count; Postgres bigint may arrive as a numeric string. */
function count(o: Obj, key: string): number | null {
  const v = o[key];
  const n = typeof v === "string" && /^\d{1,15}$/.test(v) ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * A `matches` row as a `LiveRecap`, or null when it does not have the
 * expected shape (fail closed: such a row is dropped,
 * never guessed at). Built from an allowlist of the row's typed columns: the
 * private `summary` is never read.
 */
export function liveRecapFromRow(row: unknown): LiveRecap | null {
  if (!isObj(row)) return null;
  const id = str(row, "id");
  const matchId = str(row, "match_id");
  const status = str(row, "status");
  const result = str(row, "result");
  const map = str(row, "map_name");
  const startedAt = str(row, "started_at");
  const bracketRaw = row.bracket;
  const duration = count(row, "duration_seconds");
  const damage = count(row, "damage");
  const healing = count(row, "healing");
  const kb = count(row, "killing_blows");
  const deaths = count(row, "deaths");
  if (id === null || !UUID.test(id) || matchId === null || matchId === "") return null;
  if (status === null || !(STATUS as readonly string[]).includes(status)) return null;
  if (result === null || !(RESULT as readonly string[]).includes(result)) return null;
  if (map === null || startedAt === null) return null;
  if (bracketRaw !== null && bracketRaw !== undefined && typeof bracketRaw !== "string") return null;
  if (duration === null || damage === null || healing === null || kb === null || deaths === null) {
    return null;
  }
  return {
    id,
    match_id: matchId,
    status: status as RecapStatus,
    map,
    bracket: typeof bracketRaw === "string" ? bracketRaw : null,
    result: result as MatchResult,
    started_at: startedAt,
    duration_s: duration,
    stats: { damage, healing, killing_blows: kb, deaths },
    player: null,
  };
}

/**
 * A server-rendered summary as a list entry, to seed the live list, so a live
 * final replaces the provisional the page already shows instead of adding a
 * second row. `shareId` is the recap's `/r/` id: the demo's is its match id;
 * with sign-in (M26-09) it is the matches row's UUID, which the history must
 * then carry.
 */
export function liveRecapFromSummary(m: MatchSummary, shareId: string = m.match_id): LiveRecap {
  return {
    id: shareId,
    match_id: m.match_id,
    status: m.status,
    map: m.map,
    bracket: m.bracket,
    result: m.result,
    started_at: m.started_at,
    duration_s: m.duration_s,
    stats: {
      damage: m.stats.damage,
      healing: m.stats.healing,
      killing_blows: m.stats.killing_blows,
      deaths: m.stats.deaths,
    },
    player: { name: m.player.name, class: m.player.class },
  };
}

/**
 * The push handler: the live list after one event, newest first.
 *
 * - INSERT or UPDATE of a match already shown (same `match_id`, or the same
 *   row id), seeded from the page or read earlier, replaces it in place,
 *   keeping the character name the list showed; a new one goes on top.
 * - A provisional event never replaces a final one: the final recap is the
 *   one a share link shows, and it does not go back.
 * - DELETE removes the row by id when it is one shown here; an id not in the
 *   list changes nothing.
 * - An event whose row does not parse leaves the list as it was.
 */
export function applyMatchChange(list: readonly LiveRecap[], change: MatchChange): LiveRecap[] {
  if (change.eventType === "DELETE") {
    const old = isObj(change.old) ? str(change.old, "id") : null;
    if (old === null) return [...list];
    return list.filter((r) => r.id !== old);
  }
  const next = liveRecapFromRow(change.new);
  if (next === null) return [...list];
  const at = list.findIndex((r) => r.match_id === next.match_id || r.id === next.id);
  if (at === -1) return [next, ...list];
  const current = list[at];
  if (current?.status === "final" && next.status === "provisional") return [...list];
  const out = [...list];
  out[at] = next.player === null && current ? { ...next, player: current.player } : next;
  return out;
}

/**
 * The columns the live list reads: the row's typed figures, the same
 * allowlist `liveRecapFromRow` reads. Never `summary`, which holds the
 * opponent and killer names.
 */
export const LIVE_COLUMNS =
  "id,match_id,map_name,bracket,started_at,duration_seconds,result,status,damage,healing,killing_blows,deaths";

/** How many of the player's newest recaps a poll reads. */
export const RECONCILE_LIMIT = 50;

/** How long the page waits between polls. */
export const POLL_MS = 20_000;

/**
 * Reads the player's newest rows through RLS with the player's own session,
 * on the server, for `/api/me/recent`. Throws on a database error.
 */
export function recentRowsFetcher(
  client: Pick<SupabaseClient, "from">,
  playerId: string,
): () => Promise<unknown[]> {
  return async () => {
    const { data, error } = await client
      .from("matches")
      .select(LIVE_COLUMNS)
      .eq("player_id", playerId)
      .order("started_at", { ascending: false })
      .limit(RECONCILE_LIMIT);
    if (error) throw new Error(`matches: ${error.message}`);
    const rows: unknown = data;
    return Array.isArray(rows) ? (rows as unknown[]) : [];
  };
}

/**
 * Merges the rows a poll read into the list under the push handler's
 * rules: a match already listed is replaced in place (a final never goes back
 * to provisional), a new one goes on top, and a row that does not parse is
 * dropped. Rows come newest first; they are applied oldest first so the
 * newest new one ends up on top.
 */
export function reconcileRows(list: readonly LiveRecap[], rows: readonly unknown[]): LiveRecap[] {
  let out: LiveRecap[] = [...list];
  for (const row of [...rows].reverse()) {
    out = applyMatchChange(out, { eventType: "UPDATE", new: row, old: {} });
  }
  return out;
}

/** The newest rows from this site, or null when the sign-in has expired. Throws on any other failure. */
export async function readRecent(get: typeof fetch = fetch): Promise<unknown[] | null> {
  const reply = await get("/api/me/recent", { cache: "no-store", credentials: "same-origin" });
  if (reply.status === 401) return null;
  const body: unknown = reply.ok ? await reply.json() : null;
  if (!isObj(body) || !Array.isArray(body.rows)) throw new Error(`/api/me/recent: ${reply.status}`);
  return body.rows as unknown[];
}

/** The part of `document` the poll watches. */
export interface PageVisibility {
  readonly visibilityState: string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

export interface PollHandlers {
  onRows(rows: unknown[]): void;
  onState(state: LiveState): void;
}

/**
 * Reads at once and then every `POLL_MS` while the page is visible, one read
 * at a time; a hidden page asks nothing and reads again when it is shown.
 * An expired sign-in ends it. Returns the function that stops it.
 */
export function pollRecent(
  read: () => Promise<unknown[] | null>,
  handlers: PollHandlers,
  page: PageVisibility,
): () => void {
  let stopped = false;
  let reading = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stop = (): void => {
    stopped = true;
    clearTimeout(timer);
    page.removeEventListener("visibilitychange", tick);
  };
  const again = (): void => {
    reading = false;
    if (!stopped) timer = setTimeout(tick, POLL_MS);
  };
  function tick(): void {
    clearTimeout(timer);
    if (stopped || reading || page.visibilityState !== "visible") return;
    reading = true;
    read().then(
      (rows) => {
        if (stopped) return;
        if (rows === null) {
          handlers.onState("signed-out");
          stop();
          return;
        }
        handlers.onRows(rows);
        handlers.onState("live");
        again();
      },
      () => {
        if (stopped) return;
        handlers.onState("reconnecting");
        again();
      },
    );
  }

  handlers.onState("connecting");
  page.addEventListener("visibilitychange", tick);
  tick();
  return stop;
}
