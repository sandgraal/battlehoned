/**
 * Which of the site's pictures (public/art/README.md) goes with a class, a
 * battleground or a result. Battlegrounds are identified by the name the
 * client wrote, the only thing the site stores. The four names below are in the
 * game's recorded Map table (lab/core/tests/fixtures/wago/Map.1.60.1.71037.csv);
 * any other name, a localised one included, gets the "unknown" field.
 */
import type { MatchResult } from "./types";

const CLASSES = new Set(["warrior", "paladin", "hunter", "rogue", "priest", "shaman", "mage", "warlock", "druid"]);

export type Field = "flag" | "resources" | "valley" | "unknown";

const FIELDS = new Map<string, Field>([
  ["Warsong Gulch", "flag"],
  ["Arathi Basin", "resources"],
  ["Battle for Gilneas", "resources"],
  ["Alterac Valley", "valley"],
]);

const FIELD_ALT: Record<Field, string> = {
  flag: "Two wooden forts with blue and red banners facing each other across a river gorge",
  resources: "A mine, a smithy, a water mill, a farm and stables linked by dirt roads",
  valley: "A snowbound mountain valley with a stone keep on either side",
  unknown: "A misty battlefield of broken siege engines before a ruined castle",
};

const RESULTS: Partial<Record<MatchResult, { name: string; alt: string }>> = {
  win: { name: "victory", alt: "Victory: a white banner flying in the sunrise" },
  loss: { name: "defeat", alt: "Defeat: a torn banner under a burning sunset" },
  draw: { name: "draw", alt: "Draw: a grey banner hanging still in the mist" },
};

export interface Picture {
  src: string;
  alt: string;
}

/** The backdrop for a class token ("WARLOCK"), or null for a class with none. */
export function classBackdrop(token: string | null): string | null {
  const name = token?.toLowerCase() ?? "";
  return CLASSES.has(name) ? `/art/class-${name}.webp` : null;
}

export function fieldOf(map: string): Field {
  return FIELDS.get(map) ?? "unknown";
}

export function fieldPicture(map: string, small = false): Picture {
  const field = fieldOf(map);
  return { src: `/art/field-${field}${small ? "-small" : ""}.webp`, alt: FIELD_ALT[field] };
}

/** Null when the result is not known. */
export function resultPicture(result: MatchResult): Picture | null {
  const found = RESULTS[result];
  return found ? { src: `/art/result-${found.name}.webp`, alt: found.alt } : null;
}
