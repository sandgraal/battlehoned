/**
 * The shareable story (M28-05): the parts of a timeline its owner ticks,
 * packed into the fragment of a `/t` link. Nothing is stored and the fragment
 * never reaches the server. It holds no realm, no account and no other
 * player's name; the character's own name only when ticked.
 *
 * A link can be typed by anyone, so what is read back is held to these
 * shapes and lengths, shown through `visible`, and never followed.
 */

import { visible } from "./safetext";

export interface Story {
  name: string | null;
  cls: string | null;
  level: number | null;
  itemLevel: number | null;
  saves: number;
  from: string | null;
  to: string | null;
  moments: { at: string; text: string }[];
  gear: { slot: string; name: string; itemLevel: number | null }[];
  professions: string[];
  battles: { matches: number; wins: number; losses: number } | null;
}

export const MAX_MOMENTS = 12;
const MAX_GEAR = 20;
export const MAX_FRAGMENT = 12000;

export function encodeStory(story: Story): string {
  const bytes = new TextEncoder().encode(JSON.stringify(story));
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

type Obj = Record<string, unknown>;
const rec = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
/** A whole number from 0 to `max`, or null. */
const whole = (v: unknown, max: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null;
const LEVEL = 999;
const ITEM_LEVEL = 9999;
const COUNT = 100_000;
/**
 * A dot that could make an address: before two letters (evil.com/login), or
 * inside a run of numbers (10.0.0.1/x). Item and map names have neither.
 */
const DOT = /(?<=[\p{L}\p{N}-])[.\u3002\uff0e\uff61](?=[\p{L}-]{2})|(?<=\d)\.(?=\d+\.\d)/gu;
/** A short plain string, with anything that reads as a web address broken. */
const text = (v: unknown, max = 90): string | null => {
  if (typeof v !== "string" || !v) return null;
  const clean = visible(v.slice(0, max)).replace(/:\/\//g, " ").replace(DOT, " ");
  return clean.trim() ? clean : null;
};
const date = (v: unknown): string | null =>
  typeof v === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;

export function decodeStory(fragment: string): Story | null {
  const body = fragment.replace(/^#/, "");
  if (!body || body.length > MAX_FRAGMENT || !/^[A-Za-z0-9_-]+$/.test(body)) return null;
  let parsed: unknown;
  try {
    const raw = atob(body.replace(/-/g, "+").replace(/_/g, "/"));
    parsed = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
  const s = rec(parsed);
  const saves = whole(s.saves, COUNT);
  if (saves === null) return null;
  const b = rec(s.battles);
  const matches = whole(b.matches, COUNT);
  return {
    name: text(s.name, 40),
    cls: text(s.cls, 20),
    level: whole(s.level, LEVEL),
    itemLevel: whole(s.itemLevel, ITEM_LEVEL),
    saves,
    from: date(s.from),
    to: date(s.to),
    moments: list(s.moments, MAX_MOMENTS).flatMap((m) => {
      const at = date(rec(m).at);
      const words = text(rec(m).text, 160);
      return at && words ? [{ at, text: words }] : [];
    }),
    gear: list(s.gear, MAX_GEAR).flatMap((g) => {
      const slot = text(rec(g).slot, 20);
      const name = text(rec(g).name, 60);
      return slot && name ? [{ slot, name, itemLevel: whole(rec(g).itemLevel, ITEM_LEVEL) }] : [];
    }),
    professions: list(s.professions, 8).flatMap((p) => text(p, 60) ?? []),
    battles: matches === null ? null : { matches, wins: whole(b.wins, COUNT) ?? 0, losses: whole(b.losses, COUNT) ?? 0 },
  };
}
