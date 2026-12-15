/**
 * Which game version folder a read request names (M27-24 to M27-26). Client-safe:
 * no server imports. `null` is answered only when exactly one version has
 * characters opted in on the player's PC (`syncrequest._flavor`); the site
 * cannot see which are opted in, but the synced `install show` report lists
 * the folders the install has, so a page with more than one offers them.
 */

/** A folder name as the database takes it (`_request_flavor`). */
export const FLAVOR_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The folders of an `install show` body, each a valid name, once, sorted. */
export function flavorFolders(body: unknown): string[] {
  if (!isObj(body) || !Array.isArray(body.flavors)) return [];
  const names = new Set<string>();
  for (const f of body.flavors as unknown[]) {
    if (isObj(f) && typeof f.folder === "string" && FLAVOR_NAME.test(f.folder)) names.add(f.folder);
  }
  return [...names].sort();
}

/**
 * The folder a request names: the chosen one when the page offered a choice
 * (more than one folder) and it is one of them; otherwise null, which the PC
 * resolves when one version only is opted in.
 */
export function flavorChoice(flavors: readonly string[], chosen: string): string | null {
  return flavors.length > 1 && flavors.includes(chosen) ? chosen : null;
}
