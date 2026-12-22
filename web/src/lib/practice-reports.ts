/**
 * The synced reports the practice, economy, desired-state and backups pages
 * read (M26-15). The kinds, the row shape and the report types are M26-11's
 * (`src/generated/reports.ts`); this module picks the kinds these pages draw,
 * checks each body's top level before a mapper reads it, and says where the
 * rows come from. It mirrors `characters.ts` (M26-12) for its own kinds, so
 * the two pages never share a list another ticket edits.
 *
 * - Demo mode (no Supabase variables): rows from `fixtures/practice/` (its
 *   README says how each was made) and M26-11's `fixtures/reports/`.
 * - Supabase mode: the `reports` table under the player's own session
 *   (`player.ts`), so row-level security returns only the uploader's rows.
 *   The service key is never used.
 */

import type { ReportBodies as SyncedBodies, ReportKind as SyncedKind } from "@/generated/reports";

import damagedState from "../../fixtures/practice/damaged/state-plan.json";
import damagedTrends from "../../fixtures/practice/damaged/log-practice-trends.json";
import hostileMarket from "../../fixtures/practice/hostile/market-history.json";
import hostileSnap from "../../fixtures/practice/hostile/snap-list.json";
import hostileState from "../../fixtures/practice/hostile/state-plan.json";
import hostileTrends from "../../fixtures/practice/hostile/log-practice-trends.json";
import sandboxMarket from "../../fixtures/practice/sandbox/market-history.json";
import sandboxSnap from "../../fixtures/practice/sandbox/snap-list.json";
import sandboxState from "../../fixtures/practice/sandbox/state-plan.json";
import sandboxTrends from "../../fixtures/practice/sandbox/log-practice-trends.json";
import m11Doctor from "../../fixtures/reports/doctor.json";
import m11Market from "../../fixtures/reports/market-history.json";
import m11Snap from "../../fixtures/reports/snap-list.json";
import m11State from "../../fixtures/reports/state-plan.json";
import m11Trends from "../../fixtures/reports/log-practice-trends.json";
import { DEMO_CHARACTER, isCharacterId, isDemo } from "./characters";
import { characterRows, playerRows, type PlayerDeps } from "./player";

export type {
  DoctorReport,
  MarketHistoryReport,
  PracticeTrendsReport,
  SnapListReport,
  StatePlanReport,
} from "@/generated/reports";

/** The kinds these pages draw, as the command is typed after `battlehoned`. */
export const PRACTICE_KINDS = ["log practice-trends", "market history", "state plan", "snap list", "doctor"] as const;

export type PracticeKind = (typeof PRACTICE_KINDS)[number];

// Every kind here is one M26-11 syncs; this fails to compile if one is renamed there.
export const PRACTICE_KINDS_ARE_SYNCED: PracticeKind extends SyncedKind ? true : never = true;

export function isPracticeKind(s: string): s is PracticeKind {
  return (PRACTICE_KINDS as readonly string[]).includes(s);
}

export function practiceSlug(kind: PracticeKind): string {
  return kind.replace(/\s+/g, "-");
}

export type PracticeBodies = Pick<SyncedBodies, PracticeKind>;

export interface PracticeRow<T = unknown> {
  kind: PracticeKind;
  /** ISO 8601: when the companion sent it. */
  synced_at: string;
  schema_version: string | null;
  body: T;
}

export type PracticeReports = { [K in PracticeKind]?: PracticeRow<PracticeBodies[K]> };

// ─── the shape check ─────────────────────────────────────────────────────────

type Want = "array" | "object" | "string" | "string?" | "number" | "boolean";

/** Every top-level field a mapper reads, and what it must be. */
const FIELDS: Record<PracticeKind, Record<string, Want>> = {
  "log practice-trends": { rows: "array", goals: "array", goal_words: "array", metrics: "array", notes: "array" },
  "market history": { books: "array", notes: "array", days: "number" },
  "state plan": { files: "array", notes: "array", more: "boolean" },
  "snap list": { snapshots: "array", damaged: "array" },
  doctor: { store: "object", next_steps: "array" },
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function fits(v: unknown, want: Want): boolean {
  switch (want) {
    case "array":
      return Array.isArray(v);
    case "object":
      return isRecord(v);
    case "string":
      return typeof v === "string";
    case "string?":
      return v === null || v === undefined || typeof v === "string";
    case "number":
      return typeof v === "number";
    case "boolean":
      return typeof v === "boolean";
  }
}

/**
 * The report as its kind, or null when the body lacks what the page reads.
 * A body not of the shape is shown as unreadable, never guessed at; one
 * wrong deeper down is read field by field by the mappers (`practice.ts`).
 */
export function readPracticeReport<K extends PracticeKind>(kind: K, body: unknown): PracticeBodies[K] | null {
  if (!isRecord(body)) return null;
  for (const [key, want] of Object.entries(FIELDS[kind])) {
    if (!fits(body[key], want)) return null;
  }
  return body as unknown as PracticeBodies[K];
}

export interface Collected {
  reports: PracticeReports;
  unreadable: PracticeKind[];
}

/** The newest row of each kind these pages read, each body checked against its kind. */
export function collectPracticeReports(rows: unknown[]): Collected {
  const newest = new Map<PracticeKind, { synced_at: string; schema_version: string | null; body: unknown }>();
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const kind = typeof row.kind === "string" ? row.kind : "";
    const syncedAt = typeof row.synced_at === "string" ? row.synced_at : null;
    if (!isPracticeKind(kind) || syncedAt === null || Number.isNaN(Date.parse(syncedAt))) continue;
    const have = newest.get(kind);
    if (have && Date.parse(have.synced_at) >= Date.parse(syncedAt)) continue;
    newest.set(kind, {
      synced_at: syncedAt,
      schema_version:
        typeof row.schema_version === "string" && /^[0-9a-f]{16}$/.test(row.schema_version) ? row.schema_version : null,
      body: row.body,
    });
  }
  const reports: PracticeReports = {};
  const unreadable: PracticeKind[] = [];
  for (const kind of PRACTICE_KINDS) {
    const row = newest.get(kind);
    if (!row) continue;
    const body = readPracticeReport(kind, row.body);
    if (body === null) {
      unreadable.push(kind);
      continue;
    }
    // readPracticeReport checked the body against this kind.
    (reports as Record<PracticeKind, PracticeRow>)[kind] = { kind, ...row, body };
  }
  return { reports, unreadable };
}

// ─── where the rows come from ────────────────────────────────────────────────

export type PracticeResult =
  | ({ kind: "ok" } & Collected)
  /** Supabase is configured but nobody is signed in. */
  | { kind: "signed-out" }
  | { kind: "not-found" };

const SANDBOX = [sandboxTrends, sandboxMarket, sandboxState, sandboxSnap, m11Doctor];

/** Each demo character's rows of these kinds; a demo id not listed has none synced yet. */
const DEMO_ROWS: Record<string, unknown[]> = {
  "sandgraal-rizzen": SANDBOX,
  "sandgraal-rizzen-13": [m11Trends, m11Market, m11State, m11Snap, m11Doctor],
  "sandgraal-rizzen-first-sync": [],
  "constructed-hostile-text": [hostileTrends, hostileMarket, hostileState, hostileSnap, m11Doctor],
  "constructed-damaged": [damagedTrends, damagedState, sandboxSnap],
};

export function demoPracticeIds(): string[] {
  return Object.keys(DEMO_ROWS);
}

export function demoPractice(id: string): PracticeResult {
  const rows = DEMO_ROWS[id];
  if (!rows) return { kind: "not-found" };
  return { kind: "ok", ...collectPracticeReports(rows) };
}

type Env = Record<string, string | undefined>;

/** One character's rows of these kinds (`/c/[id]/practice`, `/c/[id]/state`). */
export async function getCharacterPractice(
  id: string,
  env: Env = process.env,
  deps: PlayerDeps = {},
): Promise<PracticeResult> {
  if (!isCharacterId(id)) return { kind: "not-found" };
  if (isDemo(env)) return demoPractice(id);
  const got = await characterRows(id, PRACTICE_KINDS, { ...deps, env });
  return got.kind === "ok" ? { kind: "ok", ...collectPracticeReports(got.rows) } : got;
}

/**
 * The player's rows for the account-wide pages (`/economy`, `/backups`): the
 * newest of each kind across their characters. In the demo, the demo
 * character's.
 */
export async function getPlayerPractice(env: Env = process.env, deps: PlayerDeps = {}): Promise<PracticeResult> {
  if (isDemo(env)) return demoPractice(DEMO_CHARACTER);
  const got = await playerRows(PRACTICE_KINDS, { ...deps, env });
  return got.kind === "ok" ? { kind: "ok", ...collectPracticeReports(got.rows) } : got;
}
