/**
 * What the art route and the art panel share (M27-06). No server code: the
 * panel is a client component, so nothing here may pull in `sharp`.
 *
 * `SLOTS` and `LEVELS` are the local art cache's names
 * (`battlehoned.artstore`) and the database's check constraints
 * (`player_art.sql`).
 */

export const SLOTS = ["background", "hero", "logo", "crest", "class_icon", "spec_icon"] as const;
export type Slot = (typeof SLOTS)[number];
export const LEVELS = ["full", "install", "off"] as const;
export type Level = (typeof LEVELS)[number];
export const FACTIONS = ["alliance", "horde"] as const;
export type Faction = (typeof FACTIONS)[number];

/** The bucket's own limit: 3 MiB, for the upload and for the re-encoded result. */
export const MAX_BYTES = 3 * 1024 * 1024;
/** Pictures one player may keep. */
export const MAX_PICTURES = 12;
export const ACCEPTED = ["image/png", "image/jpeg", "image/webp"] as const;

/** What a pin names: one character, or a faction. */
export type Target = { characterId: string } | { faction: Faction };

export interface Picture {
  /** The object's uuid; its path is `<player_id>/<id>`. */
  id: string;
  /** A short-lived signed URL, for the owner's page only. */
  url: string;
}

export interface Pin {
  slot: Slot;
  picture: string;
  level: Level;
  characterId: string | null;
  faction: Faction | null;
}

/** Every error word the routes answer with. Fixed: no library text ever reaches the player. */
export const ERROR_WORDS = {
  "signed-out": "Sign in to use your own pictures.",
  forbidden: "That request did not come from this site.",
  "not-configured": "Pictures are not set up on this site yet.",
  "rate-limited": "Too many tries. Wait a minute and try again.",
  "too-large": "That picture is too large. The most is 3 MiB.",
  "length-required": "That picture's size was not given.",
  "not-image": "That is not a PNG, JPEG or WebP picture.",
  "too-many": "You keep the most pictures already. Remove one first.",
  "bad-request": "That request was not understood.",
  "not-found": "That picture or character was not found.",
  unavailable: "Pictures could not be saved just now. Try again later.",
} as const;
export type ErrorWord = keyof typeof ERROR_WORDS;

export function wordsFor(word: unknown): string {
  return typeof word === "string" && word in ERROR_WORDS ? ERROR_WORDS[word as ErrorWord] : ERROR_WORDS.unavailable;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isSlot(v: unknown): v is Slot {
  return typeof v === "string" && (SLOTS as readonly string[]).includes(v);
}
export function isLevel(v: unknown): v is Level {
  return typeof v === "string" && (LEVELS as readonly string[]).includes(v);
}
export function isFaction(v: unknown): v is Faction {
  return typeof v === "string" && (FACTIONS as readonly string[]).includes(v);
}
