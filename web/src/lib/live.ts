import type { SupabaseClient } from "@supabase/supabase-js";

import type { ClassToken, MatchResult, MatchSummary, PlayerStats, RecapStatus } from "./types";

/**
 * The live push on `/me` (ADR-0050 decision 2, and its amendment of
 * 2026-12-13): the page subscribes with Supabase Realtime to the signed-in
 * player's own `matches` rows. A new recap appears as soon as it syncs,
 * marked provisional, and the final one replaces it in place when it lands
 * (the companion's `sync_ingest` upserts on `(player_id, match_id)`, so the
 * final arrives as an UPDATE of the same row).
 *
 * The subscription uses the player's own session (the publishable key plus
 * the player's access token), never the service key. Realtime checks each
 * INSERT and UPDATE against row-level security for that session, so only the
 * player's own rows arrive. A DELETE is neither filtered nor checked against
 * RLS: every signed-in subscriber gets the deleted row's id (the default
 * replica identity, the primary key), and nothing else. In demo mode, or
 * signed out, no subscription is made.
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

/** One Realtime postgres_changes event, reduced to what the handler reads. */
export interface MatchChange {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: unknown;
  old: unknown;
}

/** What the page says about the connection. */
export type LiveState = "connecting" | "live" | "reconnecting";

/** Why there is no subscription. */
export type LiveOffReason = "demo" | "signed-out";

/**
 * What `/me` hands the live panel. `on` needs a signed-in player; sign-in is
 * M26-09's, which supplies the player id and the session's access token.
 *
 * For M26-09: realtime-js rejoins on its own after an error or a timeout, but
 * not after a CLOSED the server sends (an expired token closes the channel
 * that way). The panel then shows "Reconnecting…" and stays there, so the
 * token refresh must end the subscription and subscribe again with the new
 * token (a new `accessToken` here does that: the effect re-runs).
 */
export type LiveSetup =
  | { kind: "off"; reason: LiveOffReason }
  | { kind: "on"; url: string; publishableKey: string; playerId: string; accessToken: string };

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
 * A `matches` row from a Realtime event, as a `LiveRecap`, or null when it
 * does not have the expected shape (fail closed: such an event is dropped,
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
 *   row id), seeded from the page or pushed earlier, replaces it in place,
 *   keeping the character name the list showed; a new one goes on top.
 * - A provisional event never replaces a final one: the final recap is the
 *   one a share link shows, and it does not go back.
 * - DELETE removes the row by id when it is one shown here. A DELETE event
 *   may be another player's (Realtime applies neither the filter nor RLS to
 *   deletes, and sends only the id), so an id not in the list changes nothing.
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

/** The connection state after a channel status; null leaves it as it was. */
export function stateForStatus(status: string): LiveState | null {
  switch (status) {
    case "SUBSCRIBED":
      return "live";
    case "TIMED_OUT":
    case "CHANNEL_ERROR":
    case "CLOSED":
      return "reconnecting";
    default:
      return null;
  }
}

export interface LiveHandlers {
  onChange(change: MatchChange): void;
  onState(state: LiveState): void;
}

/**
 * The columns the live list reads: the row's typed figures, the same
 * allowlist `liveRecapFromRow` reads. Never `summary`, which holds the
 * opponent and killer names.
 */
export const LIVE_COLUMNS =
  "id,match_id,map_name,bracket,started_at,duration_seconds,result,status,damage,healing,killing_blows,deaths";

/** How many of the player's newest recaps a reconcile reads. */
export const RECONCILE_LIMIT = 50;

/** How long a failed reconcile waits before it tries again. */
export const RECONCILE_RETRY_MS = 5000;

/**
 * Reads the player's newest rows through RLS with the player's own session,
 * for the reconcile on each SUBSCRIBED. Throws on a database error.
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
 * Merges rows read by a reconcile into the list under the push handler's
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

/**
 * Subscribes to the player's own `matches` rows and returns the function that
 * ends the subscription. For INSERT and UPDATE the filter narrows the stream
 * to the player and RLS enforces it; for DELETE Realtime applies neither, and
 * every subscriber gets the deleted row's id only. A player id that is not a
 * UUID is never sent (it would be spliced into the filter), so nothing is
 * subscribed.
 *
 * Realtime sends only what changes while the channel is joined, so a recap
 * synced between the page's render and the first SUBSCRIBED, or one that
 * changed while the connection was lost, would never arrive. On every
 * SUBSCRIBED, first or after a reconnect, `fetchRecent` reads the player's
 * newest rows and each is handed to `onChange` as an UPDATE, so the push
 * handler's rules merge them. The state turns `live` only once that read has
 * finished; until then it stays `connecting` or `reconnecting`. A read that
 * fails is tried again after `RECONCILE_RETRY_MS`.
 */
export function subscribeToMatches(
  client: Pick<SupabaseClient, "channel" | "removeChannel">,
  playerId: string,
  handlers: LiveHandlers,
  fetchRecent: () => Promise<unknown[]>,
): () => void {
  if (!UUID.test(playerId)) return () => undefined;
  let stopped = false;
  // Each SUBSCRIBED starts a new reconcile; a later one supersedes it.
  let generation = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const reconcile = (gen: number): void => {
    fetchRecent().then(
      (rows) => {
        if (stopped || gen !== generation) return;
        for (const row of [...rows].reverse()) {
          handlers.onChange({ eventType: "UPDATE", new: row, old: {} });
        }
        handlers.onState("live");
      },
      () => {
        if (stopped || gen !== generation) return;
        handlers.onState("reconnecting");
        retry = setTimeout(() => {
          if (!stopped && gen === generation) reconcile(gen);
        }, RECONCILE_RETRY_MS);
      },
    );
  };

  handlers.onState("connecting");
  const channel = client
    .channel(`matches:${playerId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "matches", filter: `player_id=eq.${playerId}` },
      (payload) => {
        if (stopped) return;
        handlers.onChange({ eventType: payload.eventType, new: payload.new, old: payload.old });
      },
    )
    .subscribe((channelStatus) => {
      if (stopped) return;
      const status: string = channelStatus;
      if (status === "SUBSCRIBED") {
        generation += 1;
        clearTimeout(retry);
        reconcile(generation);
        return;
      }
      const state = stateForStatus(status);
      if (state !== null) {
        // A reconcile still running belongs to the connection just lost.
        generation += 1;
        clearTimeout(retry);
        handlers.onState(state);
      }
    });
  return () => {
    stopped = true;
    clearTimeout(retry);
    void client.removeChannel(channel);
  };
}
