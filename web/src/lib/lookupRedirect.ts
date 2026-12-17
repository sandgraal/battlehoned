/** `/lookup?region=&name=&realm=&bracket=` as the `/search` address that answers the same. */
export function searchFromLookup(sp: Record<string, string | string[] | undefined>): string {
  const one = (k: string) => (typeof sp[k] === "string" ? sp[k] : "");
  const who = [one("name"), one("realm")].filter(Boolean).join(" ");
  if (!who) return "/search";
  const q = new URLSearchParams({ q: who, type: "character" });
  for (const k of ["region", "bracket"]) if (one(k)) q.set(k, one(k));
  return `/search?${q.toString()}`;
}
