/**
 * What `/me` shows a signed-in player about their account (M26-09): the
 * characters Blizzard listed and which of them are claimed. Server-only.
 *
 * Every read runs under the player's own session (publishable key and their
 * access token), so row-level security decides what comes back; the service
 * key is never used here. Only the access token is checked: a page cannot set
 * cookies, so it never spends the refresh token. When the access token has
 * expired the player signs in again.
 */

import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { SupabaseConfig } from "./data";

export interface ListedCharacter {
  region: string;
  /** "First-Second", as Blizzard listed it. */
  name: string;
  claimed: boolean;
}

export interface Account {
  /** Null when the lists could not be read; the player is still signed in. */
  characters: ListedCharacter[] | null;
}

/** A client that asks as the player. */
export function playerClient(config: SupabaseConfig, accessToken: string): SupabaseClient {
  const client: unknown = createClient(config.url, config.publishableKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client as SupabaseClient;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const key = (row: Record<string, unknown>): string => `${str(row.region)}/${str(row.name).toLowerCase()}`;

/** The account behind this access token, or null when there is no valid session. */
export async function readAccount(
  config: SupabaseConfig,
  accessToken: string | undefined,
  client: (c: SupabaseConfig, t: string) => SupabaseClient = playerClient,
): Promise<Account | null> {
  if (!accessToken || !/^[A-Za-z0-9._-]{8,4096}$/.test(accessToken)) return null;
  try {
    const db = client(config, accessToken);
    const who = await db.auth.getUser(accessToken);
    if (who.error) return null;
    const id = who.data.user.id;
    const [listed, claimed] = await Promise.all([
      db.from("bnet_listed").select("region,name").eq("player_id", id).order("name"),
      db.from("characters").select("region,name").eq("player_id", id).eq("claimed", true),
    ]);
    if (listed.error || claimed.error) return { characters: null };
    const marked = new Set((claimed.data as Record<string, unknown>[]).map(key));
    return {
      characters: (listed.data as Record<string, unknown>[]).map((row) => ({
        region: str(row.region),
        name: str(row.name),
        claimed: marked.has(key(row)),
      })),
    };
  } catch {
    return null;
  }
}
