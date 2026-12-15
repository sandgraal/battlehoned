/**
 * The player's game version folders from their synced `install show`
 * (server-only; the pure helpers are in `flavorchoice.ts`).
 */

import { isDemo } from "./characters";
import { playerRows } from "./player";

import { flavorFolders } from "./flavorchoice";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The player's folders from their newest synced `install show`; none when signed out or not synced. */
export async function getFlavors(env: Record<string, string | undefined> = process.env): Promise<string[]> {
  if (isDemo(env)) return [];
  try {
    const got = await playerRows(["install show"], { env });
    if (got.kind !== "ok") return [];
    let newest: { at: number; body: unknown } | null = null;
    for (const row of got.rows) {
      if (!isObj(row) || row.kind !== "install show" || typeof row.synced_at !== "string") continue;
      const at = Date.parse(row.synced_at);
      if (!Number.isNaN(at) && (newest === null || at > newest.at)) newest = { at, body: row.body };
    }
    return newest ? flavorFolders(newest.body) : [];
  } catch {
    return [];
  }
}
