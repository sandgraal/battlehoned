/**
 * Matching for the site's search (M28-08): every word typed must be in an
 * entry's title or its second line; a title that starts with the words ranks
 * first. Plain text in, plain text out; safe for the browser.
 */

export const SEARCH_GROUPS = ["Characters", "Gear you wear", "Addons", "Backups", "Saved profiles", "Pages", "Commands"] as const;

export type SearchGroup = (typeof SEARCH_GROUPS)[number];

export interface SearchEntry {
  group: SearchGroup;
  title: string;
  sub: string;
  href: string;
}

/** How many of one group are shown. */
export const PER_GROUP = 6;

export function searchEntries(
  entries: readonly SearchEntry[],
  query: string,
): { group: SearchGroup; hits: SearchEntry[]; total: number }[] {
  const needle = query.trim().toLowerCase();
  const words = needle.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const rank = (e: SearchEntry) => (e.title.toLowerCase().startsWith(needle) ? 0 : e.title.toLowerCase().includes(needle) ? 1 : 2);
  return SEARCH_GROUPS.flatMap((group) => {
    const hits = entries
      .filter((e) => e.group === group && words.every((w) => `${e.title} ${e.sub}`.toLowerCase().includes(w)))
      .sort((a, b) => rank(a) - rank(b));
    return hits.length ? [{ group, hits: hits.slice(0, PER_GROUP), total: hits.length }] : [];
  });
}
