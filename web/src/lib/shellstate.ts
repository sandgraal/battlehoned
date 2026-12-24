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

/** Saves no further apart than this are one moment: nobody logs out two characters that fast. */
const SAME_MOMENT_MS = 60_000;

type CharacterRow = Record<string, unknown>;

/** When the game last saved the character, as synced; 0 when not known. */
function savedAt(row: CharacterRow): number {
  return typeof row.snapshot_at === "string" ? Date.parse(row.snapshot_at) || 0 : 0;
}

/** The highest level first, then the name. */
function byLevel(a: CharacterRow, b: CharacterRow): number {
  const level = (row: CharacterRow) => (typeof row.level === "number" ? row.level : 0);
  return level(b) - level(a) || String(a.name).localeCompare(String(b.name));
}

/**
 * The one played last first (M31-16): the menu opens the first of the list. A
 * tool that rewrites the save files (`battlehoned move`, a restore, a copied
 * game folder) writes them all at once, so their order says nothing: saves in a
 * run with no gap over a minute are one group, ordered by level (M31-16b).
 * Characters with no known save come last, ordered the same way.
 */
export function byLastPlayed(rows: CharacterRow[]): CharacterRow[] {
  const groups: CharacterRow[][] = [];
  let previous = Number.POSITIVE_INFINITY;
  for (const row of [...rows].sort((a, b) => savedAt(b) - savedAt(a))) {
    const at = savedAt(row);
    const group = groups.at(-1);
    if (group && previous - at <= SAME_MOMENT_MS) group.push(row);
    else groups.push([row]);
    previous = at;
  }
  return groups.flatMap((group) => group.sort(byLevel));
}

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
    const listed = await db
      .from("characters")
      .select("id,name,realm,level,snapshot_at")
      .eq("player_id", who.data.user.id)
      .order("name");
    if (listed.error) return { signedIn: true, characters: [] };
    return {
      signedIn: true,
      characters: byLastPlayed(listed.data).flatMap((row) =>
        typeof row.id === "string" && typeof row.name === "string"
          ? [{ id: row.id, label: typeof row.realm === "string" ? `${row.name} ${row.realm}` : row.name }]
          : [],
      ),
    };
  } catch {
    return SIGNED_OUT;
  }
}
