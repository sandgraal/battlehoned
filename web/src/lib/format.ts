import type { ClassToken, MatchResult } from "./types";

const CLASS_NAMES: Record<ClassToken, string> = {
  WARRIOR: "Warrior",
  PALADIN: "Paladin",
  HUNTER: "Hunter",
  ROGUE: "Rogue",
  PRIEST: "Priest",
  SHAMAN: "Shaman",
  MAGE: "Mage",
  WARLOCK: "Warlock",
  DRUID: "Druid",
};

export function className(token: ClassToken): string {
  return CLASS_NAMES[token];
}

/** A CSS class for the class colour (see globals.css). */
export function classColor(token: ClassToken): string {
  return `cls-${token.toLowerCase()}`;
}

/** 754 → "12:34". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

/** 123456 → "123,456", fixed to en-US so server and client agree. */
export function formatNumber(n: number): string {
  return n.toLocaleString("en-US");
}

/** A figure for a tile: damage and healing whole, anything else to one decimal at most. */
export function formatFigure(key: "damage" | "healing" | "killing_blows" | "deaths", n: number): string {
  const digits = key === "damage" || key === "healing" ? 0 : 1;
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

/** (1, "death") → "1 death"; (2, "death") → "2 deaths". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

/** "20-29" → "Levels 20-29", "39" → "Level 39"; anything else stays as sent. */
export function formatLevels(bracket: string): string {
  if (/^\d+$/.test(bracket)) return `Level ${bracket}`;
  return /^\d+\s*-\s*\d+$/.test(bracket) ? `Levels ${bracket}` : bracket;
}

/** 0.5333 → "53%". */
export function formatRate(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

export function resultLabel(result: MatchResult): string {
  switch (result) {
    case "win":
      return "Victory";
    case "loss":
      return "Defeat";
    case "draw":
      return "Draw";
    case "unknown":
      return "Result unknown";
  }
}

function dateAndTime(iso: string, timeZone: string | undefined, seconds: boolean, timeZoneName?: "short"): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone });
  const time = d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: seconds ? "2-digit" : undefined,
    hour12: false,
    timeZone,
    timeZoneName,
  });
  return `${date}, ${time}`;
}

/** ISO 8601 → "13 Dec 2026, 21:04 UTC", fixed to UTC so the page is stable. */
export function formatDate(iso: string, seconds = false): string {
  const text = dateAndTime(iso, "UTC", seconds);
  return text === null ? iso : `${text} UTC`;
}

/**
 * The same in the reader's own time zone, with the zone named ("22:04 CET"), so
 * it is not mistaken for the UTC other pages show. Only the browser can say it;
 * `timeZone` is for tests.
 */
export function formatLocalDate(iso: string, timeZone?: string, seconds = false): string {
  return dateAndTime(iso, timeZone, seconds, "short") ?? iso;
}

/** What a match that is not finished means, in the player's words. */
export const STILL_SAVING = "The game has not finished saving this match, so these figures may still change.";
