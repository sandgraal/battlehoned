/**
 * Where the character page's reports come from (M26-12).
 *
 * - Demo mode (no Supabase variables): the reports in `web/fixtures/reports/`,
 *   real `--json` output of the CLI on the repository's captured install
 *   (see that folder's README), for the characters `demo-characters.json`
 *   lists, each with the kinds it has "synced" and when.
 * - Supabase mode: the `reports` table (M26-11), read with the player's own
 *   session so row-level security returns only their rows. `/c/[id]` is
 *   private to its owner, and Battle.net sign-in (M26-09) does not exist yet,
 *   so without a session nothing is read and the page says so.
 */

import gearReport from "../../fixtures/reports/char-gear.json";
import historyReport from "../../fixtures/reports/char-history.json";
import simcReport from "../../fixtures/reports/char-simc.json";
import spellsReport from "../../fixtures/reports/char-spells.json";
import twinkReport from "../../fixtures/reports/char-twink.json";
import talentsReport from "../../fixtures/reports/talents-char.json";
import demoCharacters from "../../fixtures/reports/demo-characters.json";
import { supabaseConfig } from "./data";
import {
  isReportKind,
  readReport,
  REPORT_KINDS,
  type CharacterReports,
  type ReportKind,
  type SyncedReport,
} from "./reports";

export type CharacterResult =
  | { kind: "ok"; id: string; reports: CharacterReports; unreadable: ReportKind[] }
  /** Supabase is configured but nobody is signed in (sign-in is M26-09). */
  | { kind: "signed-out" }
  | { kind: "not-found" };

/** A character id: a demo slug or a database UUID; anything else is never queried. */
export function isCharacterId(id: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,63}$/i.test(id);
}

export function isCharacterUuid(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

/**
 * Rows of the `reports` table into the page's map: the newest row of each
 * kind the page reads, each body checked against its kind. A kind the page
 * does not read is ignored; a body that is not its kind's shape is listed as
 * unreadable rather than drawn.
 */
export function collectReports(rows: unknown[]): { reports: CharacterReports; unreadable: ReportKind[] } {
  const newest = new Map<ReportKind, { synced_at: string; schema_version: number | null; body: unknown }>();
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    const r = row as Record<string, unknown>;
    const kind = typeof r.kind === "string" ? r.kind : "";
    const syncedAt = typeof r.synced_at === "string" ? r.synced_at : null;
    if (!isReportKind(kind) || syncedAt === null || Number.isNaN(Date.parse(syncedAt))) continue;
    const have = newest.get(kind);
    if (have && Date.parse(have.synced_at) >= Date.parse(syncedAt)) continue;
    newest.set(kind, {
      synced_at: syncedAt,
      schema_version: typeof r.schema_version === "number" ? r.schema_version : null,
      body: r.body,
    });
  }
  const reports: Record<string, SyncedReport> = {};
  const unreadable: ReportKind[] = [];
  for (const kind of REPORT_KINDS) {
    const row = newest.get(kind);
    if (!row) continue;
    const body = readReport(kind, row.body);
    if (body === null) {
      unreadable.push(kind);
      continue;
    }
    reports[kind] = { kind, synced_at: row.synced_at, schema_version: row.schema_version, body };
  }
  return { reports, unreadable };
}

// ─── demo ───────────────────────────────────────────────────────────────────

const DEMO_BODIES: Record<ReportKind, unknown> = {
  "char-gear": gearReport,
  "char-twink": twinkReport,
  "talents-char": talentsReport,
  "char-spells": spellsReport,
  "char-simc": simcReport,
  "char-history": historyReport,
};

interface DemoCharacter {
  id: string;
  synced: Record<string, string>;
}

export function demoCharacterIds(): string[] {
  return (demoCharacters.characters as DemoCharacter[]).map((c) => c.id);
}

export function demoCharacter(id: string): CharacterResult {
  const found = (demoCharacters.characters as DemoCharacter[]).find((c) => c.id === id);
  if (!found) return { kind: "not-found" };
  const rows = Object.entries(found.synced).map(([kind, synced_at]) => ({
    kind,
    synced_at,
    schema_version: 1,
    body: isReportKind(kind) ? DEMO_BODIES[kind] : null,
  }));
  return { kind: "ok", id, ...collectReports(rows) };
}

// ─── supabase ───────────────────────────────────────────────────────────────

/** The one query the page makes, typed structurally so a test can stand in. */
export interface ReportsClient {
  from(table: "reports"): {
    select(columns: string): {
      eq(
        column: "character_id",
        value: string,
      ): PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
    };
  };
}

/**
 * The signed-in player's reports for one of their characters. The client
 * must carry the player's session: row-level security on `reports` returns
 * only the uploader's own rows, so another player's character reads as not
 * found. The service key is never used here.
 */
export async function readCharacterReports(client: ReportsClient, id: string): Promise<CharacterResult> {
  if (!isCharacterUuid(id)) return { kind: "not-found" };
  const { data, error } = await client
    .from("reports")
    .select("kind, schema_version, body, synced_at")
    .eq("character_id", id);
  if (error) throw new Error(`reports: ${error.message}`);
  const rows = data ?? [];
  if (rows.length === 0) return { kind: "not-found" };
  return { kind: "ok", id, ...collectReports(rows) };
}

type Env = Record<string, string | undefined>;

/** The character page's data for this process's environment. */
export function getCharacter(id: string, env: Env = process.env): Promise<CharacterResult> {
  if (!isCharacterId(id)) return Promise.resolve({ kind: "not-found" });
  if (supabaseConfig(env) === null) return Promise.resolve(demoCharacter(id));
  // No player session exists until Battle.net sign-in (M26-09): nothing
  // private is read without one. Sign-in passes its session's client to
  // readCharacterReports.
  return Promise.resolve({ kind: "signed-out" });
}
