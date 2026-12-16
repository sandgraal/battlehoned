import { formatNumber, resultLabel } from "./format";
import { visible } from "./safetext";
import { SITE_NAME } from "./site";
import type { MatchResult, PublicRecap, RecapStatus } from "./types";

/**
 * The share card's content: the Open Graph image of `/r/[id]` (M26-08).
 *
 * It takes a `PublicRecap`, which has no field that can hold another
 * player's name, and copies the player's own figures out of it field by
 * field: result, map, bracket, provisional or final, killing blows, deaths,
 * damage and healing, and the character's name only when the character is
 * claimed (the public recap's `name` is null otherwise). Never an opponent's
 * or a killer's name (ADR-0050 decision 7).
 */
export interface ShareCard {
  result: MatchResult;
  /** "Victory", "Defeat", … */
  headline: string;
  map: string;
  bracket: string | null;
  /** "level unknown" for a match sent without its level and bracket, else null. */
  levelNote: string | null;
  status: RecapStatus;
  statusLabel: string;
  /** The claimed character's name, or null: the card then names nobody. */
  name: string | null;
  figures: { label: string; value: string }[];
  siteName: string;
}

/**
 * The code points the card's font draws. The card is rendered with the font
 * that ships inside `next/og` (Geist Regular), offline. A character outside
 * it would make `next/og` fetch a fallback font from Google Fonts at request
 * time, which the site never does, so such a character is drawn as "?".
 * Measured from the font's cmap (next 16.5.1): printable ASCII, Latin-1, and
 * Latin Extended-A except the eleven code points below, plus a few marks.
 */
const EXT_A_MISSING = new Set([
  0x114, 0x115, 0x12c, 0x12d, 0x138, 0x13f, 0x140, 0x149, 0x14e, 0x14f, 0x17f,
]);
const MARKS = new Set([0x2013, 0x2014, 0x2019, 0x2026, 0x00b7]);

export function fontHas(cp: number): boolean {
  if (cp >= 0x20 && cp <= 0x7e) return true;
  if (cp >= 0xa0 && cp <= 0xff) return cp !== 0xad;
  if (cp >= 0x100 && cp <= 0x17f) return !EXT_A_MISSING.has(cp);
  return MARKS.has(cp);
}

/**
 * Text for the card: through `visible` first, so a control or format
 * character shows as its code and is never applied, then limited to what the
 * font draws ("⟨U+202E⟩" becomes "[U+202E]"; anything else outside becomes
 * "?"), and cut to `max` characters with an ellipsis.
 */
export function cardText(text: unknown, max = 40): string {
  const shown = visible(text).replace(/⟨/g, "[").replace(/⟩/g, "]");
  // Code point by code point: each one is either drawn or replaced.
  const chars = Array.from(shown, (ch) => (fontHas(ch.codePointAt(0) ?? 0) ? ch : "?"));
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : chars.join("");
}

/** The card for one public recap. */
export function shareCard(recap: PublicRecap): ShareCard {
  const provisional = recap.status === "provisional";
  return {
    result: recap.result,
    headline: resultLabel(recap.result),
    map: cardText(recap.map),
    bracket: recap.bracket !== null ? cardText(recap.bracket, 12) : null,
    levelNote: recap.player.level === null && recap.bracket === null ? "level unknown" : null,
    status: recap.status,
    statusLabel: provisional ? "Provisional" : "Final",
    name: recap.player.name !== null ? cardText(recap.player.name, 32) : null,
    figures: [
      { label: "Killing blows", value: formatNumber(recap.stats.killing_blows) },
      { label: "Deaths", value: formatNumber(recap.stats.deaths) },
      { label: "Damage", value: formatNumber(recap.stats.damage) },
      { label: "Healing", value: formatNumber(recap.stats.healing) },
    ],
    siteName: SITE_NAME,
  };
}
