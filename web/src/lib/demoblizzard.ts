/**
 * Demo mode's stand-in for Blizzard (M30-01). With no database the site shows
 * a constructed player (`roster.ts`); its listed characters are answered here,
 * through the real lookup and its mapper, from `fixtures/blizzard/` with the
 * names, classes and levels below swapped in. Constructed, like the fixtures:
 * no answer here was recorded from Blizzard. Never used with a database.
 */

import equipment from "../../fixtures/blizzard/equipment.json";
import profile from "../../fixtures/blizzard/profile.json";
import token from "../../fixtures/blizzard/token.json";
import { LookupCache, lookupCharacter, type Fetch, type LookupQuery, type LookupResult } from "./blizzard";

interface Scenario {
  /** Blizzard's HTTP status for the profile, or `ok`. */
  profile: number | "ok";
  /** `ok` with no equipment when false. */
  gear?: boolean;
  level?: number;
  cls?: { id: number; name: string };
  race?: { id: number; name: string };
  guild?: string | null;
  /** A portrait on Blizzard's render host (made up). */
  portrait?: string;
}

const SCENARIOS: Record<string, Scenario> = {
  "constructed example": { profile: "ok" },
  "frostbolt demo": {
    profile: "ok",
    level: 19,
    cls: { id: 8, name: "Mage" },
    race: { id: 1, name: "Human" },
    guild: null,
    portrait: "https://render.worldofwarcraft.com/forever-us/character/frostbolt-demo/112/1234567-avatar.jpg",
  },
  "plain gearless": { profile: "ok", gear: false, level: 12, cls: { id: 4, name: "Rogue" }, race: { id: 5, name: "Undead" } },
  "tiny newcomer": { profile: 404 },
  "busy example": { profile: 429 },
};

/** The constructed listing: names Blizzard "listed" for the demo player. */
export const DEMO_LISTED_NAMES = ["Constructed Example", "Frostbolt Demo", "Plain Gearless", "Tiny Newcomer", "Busy Example"];

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const demoFetch: Fetch = (url) => {
  return Promise.resolve(answer(url));
};

function answer(url: string): Response {
  const u = new URL(url);
  if (u.host === "oauth.battle.net") return json(200, token);
  const m = /\/character\/([^/]+)-([^/]+?)(\/equipment|\/character-media)?$/.exec(u.pathname);
  const sc = m ? SCENARIOS[`${decodeURIComponent(m[1] ?? "")} ${decodeURIComponent(m[2] ?? "")}`] : undefined;
  if (!sc) return json(404, {});
  const part = m?.[3];
  if (sc.profile !== "ok") return json(sc.profile, {});
  if (part === "/equipment") return sc.gear === false ? json(404, {}) : json(200, equipment);
  if (part === "/character-media") {
    return json(200, { assets: sc.portrait ? [{ key: "avatar", value: sc.portrait }] : [] });
  }
  const [first = "", second = ""] = (m ? [decodeURIComponent(m[1] ?? ""), decodeURIComponent(m[2] ?? "")] : []).map(
    (s) => s.charAt(0).toUpperCase() + s.slice(1),
  );
  return json(200, {
    ...profile,
    name: first,
    surname: second,
    level: sc.level ?? profile.level,
    ...(sc.cls ? { character_class: { ...profile.character_class, ...sc.cls } } : {}),
    ...(sc.race ? { race: { ...profile.race, ...sc.race } } : {}),
    ...(sc.guild === null ? { guild: undefined } : {}),
    average_item_level: undefined,
    equipped_item_level: undefined,
  });
}

const cache = new LookupCache();
const ENV = { BLIZZARD_CLIENT_ID: "demo-constructed-client", BLIZZARD_CLIENT_SECRET: "demo-constructed-secret" };

export function demoLookup(q: LookupQuery): Promise<LookupResult> {
  return lookupCharacter(q, { env: ENV, fetch: demoFetch, cache });
}
