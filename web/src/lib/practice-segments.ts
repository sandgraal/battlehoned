/**
 * The segments of a synced `battlehoned log practice` report (M27-11, M27-12) and
 * two of them side by side. Pure functions: they read the report's own
 * figures, never a combat log. Only the rates (casts a minute, damage a
 * second) are worked out here, from the segment's count and length.
 */

import type { PracticeReport } from "@/generated/reports";

import { arr, num, rec, str } from "./character";
import { formatNumber } from "./format";
import { visible } from "./safetext";

export interface SegmentView {
  /** The number `--segment` takes: the log's own, kept when others are left out. */
  index: number;
  day: string;
  clock: string;
  /** Seconds since the epoch, or null when the time as written does not say. */
  startS: number | null;
  endS: number | null;
  seconds: number;
  casts: number;
  damage: number;
  castsPerMinute: number | null;
  dps: number | null;
  targets: string[];
}

export interface SegmentsView {
  /** The log's file name, without its folder. */
  file: string | null;
  gap: number | null;
  segments: SegmentView[];
  /** Segments the report lists none of: past the command's limit, or cut to fit the sync. */
  missing: number;
}

export function isPracticeBody(body: Record<string, unknown>): boolean {
  return Array.isArray(body.segments) && (body.file === null || typeof body.file === "string");
}

/**
 * A log time as the client writes it, "4/1/2026 02:16:35.890-4" (month, day,
 * year, clock, hours from UTC), as seconds since the epoch. Null for any
 * other form (an older log names no year), so nothing is guessed.
 */
export function logSeconds(text: unknown): number | null {
  if (typeof text !== "string") return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})(\.\d{1,4})?([+-]\d{1,2})(?::?(\d{2}))?$/.exec(text);
  if (!m) return null;
  const [, month, day, year, hour, minute, second, fraction, zone, zoneMinutes] = m;
  const utc = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  const sign = (zone as string).startsWith("-") ? -1 : 1;
  const offset = sign * (Math.abs(Number(zone)) * 60 + Number(zoneMinutes ?? 0)) * 60;
  return utc / 1000 + Number(fraction ?? 0) - offset;
}

function clockOf(text: string): string {
  return (text.split(" ").pop() ?? "").split(".", 1)[0] ?? "";
}

function perMinute(count: number, seconds: number): number | null {
  return seconds > 0 ? (count * 60) / seconds : null;
}

export function segmentsView(report: PracticeReport): SegmentsView {
  const segments: SegmentView[] = [];
  for (const raw of arr(report.segments)) {
    const s = rec(raw);
    const index = num(s.index);
    if (index === null || !Number.isInteger(index) || index < 1) continue;
    const start = str(s.start) ?? "";
    const seconds = num(s.seconds) ?? 0;
    const casts = num(s.casts) ?? 0;
    const damage = num(s.damage) ?? 0;
    segments.push({
      index,
      day: visible(start.split(" ", 1)[0] ?? ""),
      clock: visible(clockOf(start)),
      startS: logSeconds(start),
      endS: logSeconds(s.end),
      seconds,
      casts,
      damage,
      castsPerMinute: perMinute(casts, seconds),
      dps: seconds > 0 ? damage / seconds : null,
      targets: arr(s.targets)
        .filter((t): t is string => typeof t === "string")
        .map(visible),
    });
  }
  const file = str(report.file);
  return {
    file: file ? (file.split(/[/\\]/).pop() ?? null) : null,
    gap: num(report.gap),
    segments,
    missing: (num(report.segments_left_out) ?? 0) + (num(report.segments_cut) ?? 0),
  };
}

export function rate(value: number | null): string {
  return value === null ? "not known" : (Math.round(value * 10) / 10).toFixed(1);
}

export function length(seconds: number): string {
  return `${(Math.round(seconds * 10) / 10).toFixed(1)} s`;
}

export interface CompareRow {
  label: string;
  base: string;
  other: string;
  /** `other` minus `base`, signed; "" when either is not known. */
  change: string;
}

function row(
  label: string,
  base: number | null,
  other: number | null,
  shown: (v: number | null) => string,
  digits: number,
): CompareRow {
  let change = "";
  if (base !== null && other !== null) {
    const d = Number((other - base).toFixed(digits));
    change = d === 0 ? "0" : `${d > 0 ? "+" : "-"}${formatNumber(Math.abs(d))}`;
  }
  return { label, base: shown(base), other: shown(other), change };
}

const count = (v: number | null): string => (v === null ? "not known" : formatNumber(v));

/** `other` against `base`. */
export function compareSegments(base: SegmentView, other: SegmentView): CompareRow[] {
  return [
    row("Length", base.seconds, other.seconds, (v) => length(v ?? 0), 1),
    row("Casts", base.casts, other.casts, count, 0),
    row("Casts a minute", base.castsPerMinute, other.castsPerMinute, rate, 1),
    row("Damage", base.damage, other.damage, count, 0),
    row("Damage a second", base.dps, other.dps, rate, 1),
  ];
}

export function segmentName(s: SegmentView): string {
  const on = s.targets.length ? `, ${s.targets.join(", ")}` : "";
  return `${s.index}: ${s.day} ${s.clock}, ${length(s.seconds)}${on}`;
}
