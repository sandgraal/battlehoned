/**
 * The signed-in player's own session and rows (M27-30). Server-only.
 *
 * Everything here asks with the publishable key and the player's access token
 * from the `wl_access` cookie, after `getUser` has accepted it, so row-level
 * security returns only that player's rows. The service key is never used, and
 * another player's character reads as not found.
 */

import "server-only";

import { cookies } from "next/headers";

import { playerClient } from "./account";
import { supabaseConfig, type SupabaseConfig } from "./data";
import type { LiveSetup } from "./live";
import type { PlanSetup } from "./plans";

/** The session cookie Battle.net sign-in sets (M26-09). */
export const ACCESS_COOKIE = "wl_access";

const TOKEN = /^[A-Za-z0-9._-]{8,4096}$/;

export function isCharacterUuid(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

/** The part of a database client a session needs. */
export interface AuthClient {
  auth: { getUser(token: string): PromiseLike<{ error: unknown; data?: { user: { id: string } | null } }> };
}

export interface Answer {
  data: unknown[] | null;
  error: { message: string } | null;
}

export interface Query extends PromiseLike<Answer> {
  eq(column: string, value: string): Query;
  in(column: string, values: readonly string[]): Query;
}

/** The part of the database client the report reads call, so a test can stand in. */
export interface StoreClient extends AuthClient {
  from(table: "reports" | "characters"): { select(columns: string): Query };
}

/** What a test injects; a page passes nothing and gets its own request's session. */
export interface PlayerDeps<C = StoreClient> {
  env?: Record<string, string | undefined>;
  accessToken?: () => Promise<string | undefined>;
  client?: (config: SupabaseConfig, token: string) => C;
}

export interface PlayerSession<C> {
  db: C;
  token: string;
  userId: string | null;
}

/** This request's player, or null with no cookie or one the database refuses. */
export async function playerSession<C extends AuthClient = StoreClient>(
  config: SupabaseConfig,
  deps: PlayerDeps<C> = {},
): Promise<PlayerSession<C> | null> {
  const token = deps.accessToken ? await deps.accessToken() : (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token || !TOKEN.test(token)) return null;
  const make =
    deps.client ??
    ((c: SupabaseConfig, t: string) => {
      const made: unknown = playerClient(c, t);
      return made as C;
    });
  const db = make(config, token);
  const who = await db.auth.getUser(token);
  if (who.error) return null;
  return { db, token, userId: who.data?.user?.id ?? null };
}

const COLUMNS = "character_id, kind, schema_version, body, synced_at";

export function rowsOf(answer: Answer, what = "reports"): unknown[] {
  if (answer.error) throw new Error(`${what}: ${answer.error.message}`);
  return answer.data ?? [];
}

export type PlayerRows = { kind: "ok"; rows: unknown[] } | { kind: "signed-out" };
export type CharacterRows = PlayerRows | { kind: "not-found" };

/** One character's report rows of these kinds; not found unless the character is the player's. */
export async function characterRows(
  id: string,
  kinds: readonly string[],
  deps: PlayerDeps = {},
): Promise<CharacterRows> {
  const config = supabaseConfig(deps.env ?? process.env);
  const session = config ? await playerSession(config, deps) : null;
  if (!session) return { kind: "signed-out" };
  if (!isCharacterUuid(id)) return { kind: "not-found" };
  const { db } = session;
  if (rowsOf(await db.from("characters").select("id").eq("id", id), "characters").length === 0) {
    return { kind: "not-found" };
  }
  return { kind: "ok", rows: rowsOf(await db.from("reports").select(COLUMNS).eq("character_id", id).in("kind", kinds)) };
}

/** The report rows of these kinds across the player's characters. */
export async function playerRows(kinds: readonly string[], deps: PlayerDeps = {}): Promise<PlayerRows> {
  const config = supabaseConfig(deps.env ?? process.env);
  const session = config ? await playerSession(config, deps) : null;
  if (!session) return { kind: "signed-out" };
  return { kind: "ok", rows: rowsOf(await session.db.from("reports").select(COLUMNS).in("kind", kinds)) };
}

// ─── what the browser does with the player's session ─────────────────────────

/**
 * Whether this page may queue plans (M26-16): "on" for a signed-in player,
 * whose button then inserts under their own session. The token is in that
 * page's data, which is why these pages are `private, no-store`.
 */
export async function planSetup(deps: PlayerDeps<AuthClient> = {}): Promise<PlanSetup> {
  const config = supabaseConfig(deps.env ?? process.env);
  const session = config ? await playerSession(config, deps) : null;
  if (!config || !session) return { kind: "off" };
  return { kind: "on", url: config.url, publishableKey: config.publishableKey, accessToken: session.token };
}

/** The live push on `/me` (M26-08), for a signed-in player's own matches. */
export async function liveSetup(deps: PlayerDeps<AuthClient> = {}): Promise<LiveSetup> {
  const config = supabaseConfig(deps.env ?? process.env);
  const session = config ? await playerSession(config, deps) : null;
  if (!config || !session?.userId) return { kind: "off", reason: "signed-out" };
  return {
    kind: "on",
    url: config.url,
    publishableKey: config.publishableKey,
    playerId: session.userId,
    accessToken: session.token,
  };
}
