/**
 * What `/live` shows (M27-11): the newest synced match, and the latest match
 * the player's combat log shows (`battlehoned live recap`) with what they cast in
 * it (`battlehoned log practice`). The server builds it (`app/live/data.ts`) and
 * the page polls it; only what the page draws is in it. Pure functions.
 */

import { BATTLEHONED } from "@/lib/command";
import type { LiveRecapReport, PracticeReport } from "@/generated/reports";
import { rivalKey } from "@/lib/anchors";
import { arr, num, rec, str } from "@/lib/character";
import type { LiveRecap } from "@/lib/live";
import { segmentsView, type SegmentView } from "@/lib/practice-segments";
import { visible } from "@/lib/safetext";

export interface Loaded<T> {
  report: T | null;
  synced_at: string | null;
  unreadable: boolean;
}

export interface Opponent {
  name: string;
  /** `Name-Realm`, as the opponent book keys it. */
  book: string;
  hits: number;
  youKilled: boolean;
  killedYou: boolean;
}

export type CastsView =
  | {
      kind: "ok";
      segments: SegmentView[];
      casts: number;
      damage: number;
      /** The report lists fewer segments than the log holds. */
      cut: boolean;
      synced_at: string;
    }
  /** Not synced, unreadable, of another log or character, or with no segment in the match's time. */
  | { kind: "not-synced" | "unreadable" | "other-log" | "no-times" | "none" };

export interface MatchView {
  zone: string;
  /** ISO 8601, or null when the log gave no time. */
  startedAt: string | null;
  durationS: number | null;
  /** The log does not show the match's end yet. */
  provisional: boolean;
  result: "won" | "lost" | null;
  killingBlows: number | null;
  deaths: number | null;
  /** The combat log held nothing of the fight. */
  logOff: boolean;
  unknownMap: boolean;
  opponents: Opponent[];
  casts: CastsView;
  /** The command that breaks the casts down by spell, or null without the match's times. */
  command: string[] | null;
}

export type RecapView =
  | { kind: "not-synced" }
  | { kind: "unreadable"; synced_at?: string }
  | { kind: "ok"; synced_at: string; character: string | null; match: MatchView | null; words: string };

export interface LiveFeed {
  /** The newest synced match, or null when none has synced. */
  match: LiveRecap | null;
  /** The character of that match, for its own pages; null when not known. */
  matchCharacter?: string | null;
  /** The character the log's recap is of. */
  recapCharacter?: string | null;
  recap: RecapView;
}

export function isRecapBody(body: Record<string, unknown>): boolean {
  const m = body.match;
  return m === null || (typeof m === "object" && !Array.isArray(m));
}

function fileName(path: string): string {
  return path.split(/[/\\]/).pop() ?? "";
}

/** The segments of the synced practice report that ran during the match. */
export function castsIn(
  practice: Loaded<PracticeReport>,
  match: { log: string; start: number | null; end: number | null },
  character: string | null,
): CastsView {
  if (practice.unreadable) return { kind: "unreadable" };
  if (!practice.report || practice.synced_at === null) return { kind: "not-synced" };
  const view = segmentsView(practice.report);
  const whose = str(practice.report.of_character);
  if (view.file !== fileName(match.log) || (whose !== null && character !== null && whose !== character)) {
    return { kind: "other-log" };
  }
  const { start, end } = match;
  if (start === null || end === null || view.segments.some((s) => s.startS === null || s.endS === null)) {
    return { kind: "no-times" };
  }
  // The match's times are whole seconds: a second of slack at each end.
  const segments = view.segments.filter((s) => (s.startS as number) <= end + 1 && (s.endS as number) >= start - 1);
  if (!segments.length) return { kind: "none" };
  return {
    kind: "ok",
    segments,
    casts: segments.reduce((n, s) => n + s.casts, 0),
    damage: segments.reduce((n, s) => n + s.damage, 0),
    cut: view.missing > 0,
    synced_at: practice.synced_at,
  };
}

function iso(seconds: number | null): string | null {
  if (seconds === null) return null;
  const d = new Date(seconds * 1000);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function recapView(recap: Loaded<LiveRecapReport>, practice: Loaded<PracticeReport>): RecapView {
  if (recap.unreadable) return { kind: "unreadable", synced_at: recap.synced_at ?? undefined };
  const body = recap.report;
  if (!body || recap.synced_at === null) return { kind: "not-synced" };
  const character = str(body.character);
  const base = {
    kind: "ok" as const,
    synced_at: recap.synced_at,
    character: character === null ? null : visible(character),
  };
  if (!body.match) {
    return { ...base, match: null, words: visible(str(body.match_words) ?? "The combat logs show no match.") };
  }
  const m = rec(body.match);
  const start = num(m.start);
  const end = num(m.end);
  return {
    ...base,
    words: "",
    match: {
      zone: visible(str(m.zone) ?? "Unnamed place"),
      startedAt: iso(start),
      durationS: start !== null && end !== null ? Math.max(0, end - start) : null,
      provisional: m.over !== true,
      result: m.result === "won" || m.result === "lost" ? m.result : null,
      killingBlows: num(m.killing_blows),
      deaths: num(m.deaths),
      logOff: m.logged === 0,
      unknownMap: m.unknown_map === true,
      opponents: arr(m.opponents).map((raw) => {
        const o = rec(raw);
        const realm = str(o.realm);
        return {
          name: visible(`${str(o.name) ?? "Unknown"}${realm ? `-${realm}` : ""}`),
          book: str(o.name) ? rivalKey({ name: String(o.name), realm: realm ?? "" }) : "",
          hits: num(o.hits) ?? 0,
          youKilled: o.killed_by_you === true,
          killedYou: o.killed_you === true,
        };
      }),
      casts: castsIn(practice, { log: str(m.log) ?? "", start, end }, character),
      command:
        start !== null && end !== null
          ? [...BATTLEHONED, "log", "practice", "--since", String(Math.floor(start)), "--until", String(Math.ceil(end))]
          : null,
    },
  };
}
