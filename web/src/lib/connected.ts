/**
 * Whether the signed-in player's computer is set up (M31-16): a computer that
 * is still connected has sent something. It decides what `/` and `/me` still
 * ask for. Server-only; read under the player's own session.
 */

import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { playerClient } from "./account";
import { computersOf, type ConnectionClient } from "./authRoutes";
import type { SupabaseConfig } from "./data";

/** False also when it cannot be read: the page then offers setting up, which does no harm. */
export async function computerSends(
  config: SupabaseConfig,
  accessToken: string,
  client: (c: SupabaseConfig, t: string) => SupabaseClient = playerClient,
): Promise<boolean> {
  try {
    const made: unknown = client(config, accessToken);
    const computers = await computersOf(made as ConnectionClient);
    const sent = new Set(computers?.sent);
    return computers?.devices.some((id) => sent.has(id)) ?? false;
  } catch {
    return false;
  }
}
