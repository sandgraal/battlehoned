/**
 * The outside addresses the site builds or follows (M26-10), from
 * `src/generated/links.json`, which `scripts/gen_web_links.py` writes from
 * the local tool's `link_sites.toml` and `bnet_games.toml`. Never edit the
 * JSON by hand: change the TOML and regenerate.
 *
 * - `wowheadItem(id)` builds an item's Wowhead address as the local tool does.
 * - `siteUrl(url, site)` accepts an address a report carries only when it is
 *   https:, on exactly that site's origin, with no user name or password, and
 *   written back unchanged by the URL parser (the local page's rule).
 */

import generated from "@/generated/links.json";

export interface LinkSite {
  name: string;
  origin: string;
}

export interface LinkTemplate {
  site: string;
  label: string;
  path: string;
  fields: Record<string, string>;
}

export interface LinkExample {
  link: string;
  given: Record<string, string | number | undefined>;
  address: string;
}

export interface LinksData {
  room: string;
  limits: { id: number; level: number };
  sites: Record<string, LinkSite>;
  links: Record<string, LinkTemplate>;
  examples: LinkExample[];
  bnet: { game: string; namespace: string; character: string };
}

export const LINKS: LinksData = generated;

export type SiteKey = "wowhead" | "forevertwinking";

export function site(key: SiteKey): LinkSite {
  const s = LINKS.sites[key];
  if (!s) throw new Error(`links.json has no site ${key}`);
  return s;
}

function template(key: string): LinkTemplate {
  const t = LINKS.links[key];
  if (!t) throw new Error(`links.json has no link ${key}`);
  return t;
}

/** An address on exactly `key`'s origin, as the URL parser writes it, or null. */
export function siteUrl(url: unknown, key: SiteKey): string | null {
  if (typeof url !== "string" || !url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (u.origin !== site(key).origin) return null;
  return u.toString() === url ? url : null;
}

/** A game id the client uses: a whole number from 1 to `[limits] id`. */
export function isGameId(id: unknown): id is number {
  return typeof id === "number" && Number.isInteger(id) && id >= 1 && id <= LINKS.limits.id;
}

/** An item's Wowhead page, or null for an id the game does not use. */
export function wowheadItem(id: unknown): string | null {
  if (!isGameId(id)) return null;
  const t = template("wowhead_item");
  const url = site(t.site as SiteKey).origin + t.path.replace("{id}", String(id));
  return siteUrl(url, "wowhead");
}

/** The profile API's namespace for a region, from `bnet_games.toml`. */
export function profileNamespace(region: string): string {
  return LINKS.bnet.namespace.replace("{region}", region);
}

/** The profile API's character path for already lowercased, encoded names. */
export function profilePath(first: string, second: string): string {
  return LINKS.bnet.character.replace("{first}", first).replace("{second}", second);
}
