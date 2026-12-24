/**
 * Whether the signed-in player's computer is set up (M31-16): a computer that
 * is still connected has sent something. It decides what `/` and `/me` still
 * ask for. Server-only; read under the player's own session.
 */

import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { playerClient } from "./account";
import { computersOf, type ConnectionClient } from "./authRoutes";
import { supabaseConfig, type SupabaseConfig } from "./data";
import { accessToken as sessionToken } from "./sessiontoken";
import type { Computer } from "./syncwords";

type Client = (c: SupabaseConfig, t: string) => SupabaseClient;

/** Whether one of the player's computers sends; "unknown" when it cannot be read. */
export async function computerState(config: SupabaseConfig, accessToken: string, client: Client = playerClient): Promise<Computer> {
  try {
    const made: unknown = client(config, accessToken);
    const computers = await computersOf(made as ConnectionClient);
    if (!computers) return "unknown";
    const sent = new Set(computers.sent);
    return computers.devices.some((id) => sent.has(id)) ? "sends" : "none";
  } catch {
    return "unknown";
  }
}

/** False also when it cannot be read: the page then offers setting up, which does no harm. */
export async function computerSends(config: SupabaseConfig, accessToken: string, client: Client = playerClient): Promise<boolean> {
  return (await computerState(config, accessToken, client)) === "sends";
}

/**
 * This request's answer, for the empty states. The demo shows what a player
 * with no computer sees; a visitor who is signed out cannot be told.
 */
export async function computerHere(env: Record<string, string | undefined> = process.env): Promise<Computer> {
  const config = supabaseConfig(env);
  if (!config) return "none";
  // Outside any catch: reading the cookies is how Next learns the page is per request.
  const token = await sessionToken();
  return token ? computerState(config, token) : "unknown";
}
