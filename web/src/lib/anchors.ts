/** One of the player's own battleground pages. */
export function matchHref(characterId: string, matchId: string): string {
  return `/c/${encodeURIComponent(characterId)}/matches/${encodeURIComponent(matchId)}`;
}

/** `Name-Realm`, as the opponent book and the crew book key a player. */
export function rivalKey(r: { name: string; realm: string }): string {
  return r.realm ? `${r.name}-${r.realm.replace(/\s+/g, "")}` : r.name;
}

/** The ids of an opponent's row in the opponent book, and of the live page's prep entries. */
export const opponentAnchor = (name: string): string => `opp-${encodeURIComponent(name)}`;
export const mapAnchor = (map: string): string => `prep-${encodeURIComponent(map)}`;
export const classAnchor = (token: string): string => `prep-${token}`;
