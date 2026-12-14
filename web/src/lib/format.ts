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

/** ISO 8601 → "13 Dec 2026, 21:04 UTC", fixed to UTC so the page is stable. */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const time = d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  });
  return `${date}, ${time} UTC`;
}
