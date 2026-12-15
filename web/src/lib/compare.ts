/**
 * "Fetch from Blizzard" and "Compare gear" for a synced character (M27-09),
 * on the web only: the synced `char gear` against the profile Blizzard's API
 * returns, through the lookup's own client (`lib/blizzard`), which keeps an
 * answer one day and never more than the 30 days Blizzard's terms allow.
 *
 * The region and both names come from the player's own synced report, read
 * under their session, never from the request.
 */

import { lookupCharacter, parseLookup, OUTCOME_WORDS, type LookupDeps, type LookupItem } from "./blizzard";
import { arr, num, recs, str } from "./character";
import { lookupLimiter, type RateLimiter } from "./ratelimit";
import { getCharacterReports, type StoreDeps } from "./reportstore";
import { visible } from "./safetext";

/** Blizzard's slot types, in the client's slot order (1 to 19). */
const SLOTS = [
  ["HEAD", "Head"],
  ["NECK", "Neck"],
  ["SHOULDER", "Shoulder"],
  ["SHIRT", "Shirt"],
  ["CHEST", "Chest"],
  ["WAIST", "Waist"],
  ["LEGS", "Legs"],
  ["FEET", "Feet"],
  ["WRIST", "Wrist"],
  ["HANDS", "Hands"],
  ["FINGER_1", "Finger 1"],
  ["FINGER_2", "Finger 2"],
  ["TRINKET_1", "Trinket 1"],
  ["TRINKET_2", "Trinket 2"],
  ["BACK", "Back"],
  ["MAIN_HAND", "Main Hand"],
  ["OFF_HAND", "Off Hand"],
  ["RANGED", "Ranged"],
  ["TABARD", "Tabard"],
] as const;

export interface CompareRow {
  slot: string;
  slotName: string;
  /** The item's name in each, or null when that side has nothing in the slot. */
  synced: string | null;
  blizzard: string | null;
  /** `name-differs`: the same item id under another name, with nothing to tell a suffix from a translation. */
  result: "same" | "name-differs" | "different" | "synced-only" | "blizzard-only";
}

/**
 * One item worn on both sides. The id decides which item it is. A random
 * suffix is a bonus id, so the bonus lists tell two suffixes apart in any
 * language. Names alone never make a difference: the client's language is not
 * in the report, and a German record names the same item in German.
 */
function sameSlot(mine: Record<string, unknown>, theirs: LookupItem): CompareRow["result"] {
  if (num(mine.item_id) !== theirs.itemId) return "different";
  const bonus = arr(mine.bonus_ids);
  const given = theirs.bonusIds;
  if (bonus.length > 0 && given !== null && given.length > 0) {
    return bonus.every((id) => (given as unknown[]).includes(id)) ? "same" : "different";
  }
  const suffixed = bonus.length > 0 || num(mine.suffix_id) !== null || (given?.length ?? 0) > 0;
  const renamed = str(mine.name) !== null && theirs.name !== null && visible(str(mine.name) ?? "") !== theirs.name;
  return suffixed && renamed ? "name-differs" : "same";
}

/**
 * Slot by slot. Slots empty on both sides are left out. Item levels are not
 * compared: Forever's replies carry none.
 */
export function compareGear(gear: unknown, items: LookupItem[]): CompareRow[] {
  const mine = recs((gear as { slots?: unknown } | null)?.slots);
  const rows: CompareRow[] = [];
  SLOTS.forEach(([type, slotName], i) => {
    const a = mine.find((s) => num(s.slot) === i + 1);
    const b = items.find((s) => s.slot === type || (type === "SHIRT" && s.slot === "BODY"));
    if (!a && !b) return;
    const aName = a ? visible(str(a.name) || `Item ${num(a.item_id) ?? "?"}`) : null;
    const bName = b ? (b.name ?? `Item ${b.itemId ?? "?"}`) : null;
    const result = !a ? "blizzard-only" : !b ? "synced-only" : sameSlot(a, b);
    rows.push({ slot: type, slotName, synced: aName, blizzard: bName, result });
  });
  return rows;
}

export type CompareResult =
  | {
      status: "ok";
      rows: CompareRow[];
      name: string;
      fetchedAt: string;
      cached: boolean;
      /** When the compared gear was synced. */
      syncedAt: string;
    }
  | { status: "error"; message: string };

export interface CompareDeps extends LookupDeps {
  store?: StoreDeps<"char gear">;
  limiter?: RateLimiter;
}

function fail(message: string): CompareResult {
  return { status: "error", message };
}

export async function compareWithBlizzard(
  characterId: string,
  client: string,
  deps: CompareDeps = {},
): Promise<CompareResult> {
  const own = await getCharacterReports(characterId, ["char gear"], deps.store);
  if (own.kind !== "ok") return fail("Sign in to compare this character.");
  const loaded = own.reports["char gear"];
  const gear = loaded.report as Record<string, unknown> | null;
  if (!gear || !loaded.synced_at) return fail("Sync this character's gear first: there is nothing to compare.");
  const parsed = parseLookup({ region: gear.region, name: gear.first_name, realm: gear.second_name });
  if (!parsed.ok) return fail("The synced report does not give a region and two names Blizzard can be asked for.");
  const now = (deps.now ?? (() => new Date()))();
  if (!(deps.limiter ?? lookupLimiter).take(client, now.getTime()).ok) {
    return fail("Too many lookups from your address. Try again in a minute.");
  }
  const found = await lookupCharacter(parsed.query, deps);
  if (found.status !== "ok") return fail(OUTCOME_WORDS[found.status]);
  if (found.view.items === null) return fail("Blizzard returned no equipment for this character, so nothing is compared.");
  return {
    status: "ok",
    rows: compareGear(gear, found.view.items),
    name: found.view.name,
    fetchedAt: found.view.fetchedAt,
    cached: found.cached,
    syncedAt: loaded.synced_at,
  };
}
