/**
 * What the header knows of the visitor (M27-02). With no database, the demo
 * characters. With one, `/api/shell` answers for the signed-in player under
 * their own session, so no page's HTML carries another request's names.
 */

import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { playerClient } from "./account";
import type { SupabaseConfig } from "./data";
import { SIGNED_OUT, type ShellState } from "./nav";

const TOKEN = /^[A-Za-z0-9._-]{8,4096}$/;

export async function readShellState(
  config: SupabaseConfig,
  accessToken: string | undefined,
  client: (c: SupabaseConfig, t: string) => SupabaseClient = playerClient,
): Promise<ShellState> {
  if (!accessToken || !TOKEN.test(accessToken)) return SIGNED_OUT;
  try {
    const db = client(config, accessToken);
    const who = await db.auth.getUser(accessToken);
    if (who.error) return SIGNED_OUT;
    const listed = await db.from("characters").select("id,name,realm").eq("player_id", who.data.user.id).order("name");
    if (listed.error) return { signedIn: true, characters: [] };
    return {
      signedIn: true,
      characters: (listed.data as Record<string, unknown>[]).flatMap((row) =>
        typeof row.id === "string" && typeof row.name === "string"
          ? [{ id: row.id, label: typeof row.realm === "string" ? `${row.name} ${row.realm}` : row.name }]
          : [],
      ),
    };
  } catch {
    return SIGNED_OUT;
  }
}
