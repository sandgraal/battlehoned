/**
 * One loader for synced reports (M27-02), for any kinds M26-11 (and later
 * M27-03) syncs. Server-only.
 *
 * - Demo mode (no Supabase variables): a demo character's rows, and for the
 *   two real saves the rows of `fixtures/reports/` for the kinds the
 *   character page does not draw. The folder is read, so a new fixture needs
 *   no line here.
 * - Supabase mode: the `reports` table under the player's own session, so
 *   row-level security returns only their rows. The service key is never used.
 *
 * Every kind asked for comes back as `{report, synced_at, unreadable}`: all
 * empty when it was never synced, `unreadable` when the body is not the shape
 * the pages read (`readReport` for the character page's kinds, else any
 * object, or the caller's own check).
 */

import "server-only";

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { ReportBodies, ReportKind } from "@/generated/reports";

import { DEMO_CHARACTER, demoRows } from "./characters";
import { supabaseConfig } from "./data";
import { characterRows, playerRows, type PlayerDeps, type StoreClient } from "./player";
import { isPageKind, readReport } from "./reports";

export interface LoadedReport<T> {
  report: T | null;
  synced_at: string | null;
  unreadable: boolean;
}

export type LoadedReports<K extends ReportKind> = { [P in K]: LoadedReport<ReportBodies[P]> };

export type ReportsResult<K extends ReportKind> =
  | { kind: "ok"; reports: LoadedReports<K> }
  | { kind: "signed-out" }
  | { kind: "not-found" };

export type { StoreClient };

export interface StoreDeps<K extends ReportKind> extends PlayerDeps {
  /** A kind's own shape check, for a body the default would take on trust. */
  checks?: Partial<Record<K, (body: Record<string, unknown>) => boolean>>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Each kind's newest row among `rows`, checked. */
export function loadRows<K extends ReportKind>(
  rows: unknown[],
  kinds: readonly K[],
  checks: StoreDeps<K>["checks"] = {},
): LoadedReports<K> {
  const out = {} as Record<K, LoadedReport<unknown>>;
  for (const kind of kinds) {
    let body: unknown;
    let synced: string | null = null;
    for (const row of rows) {
      if (!isRecord(row) || row.kind !== kind) continue;
      const at = typeof row.synced_at === "string" ? row.synced_at : null;
      if (at === null || Number.isNaN(Date.parse(at))) continue;
      if (synced !== null && Date.parse(synced) >= Date.parse(at)) continue;
      synced = at;
      body = row.body;
    }
    if (synced === null) {
      out[kind] = { report: null, synced_at: null, unreadable: false };
      continue;
    }
    const check = checks[kind];
    const fits =
      isRecord(body) && (check ? check(body) : true) && (isPageKind(kind) ? readReport(kind, body) !== null : true);
    out[kind] = { report: fits ? body : null, synced_at: synced, unreadable: !fits };
  }
  return out as LoadedReports<K>;
}

// ─── demo ───────────────────────────────────────────────────────────────────

function fixtureRows(): unknown[] {
  const folder = path.join(process.cwd(), "fixtures", "reports");
  return readdirSync(folder)
    .filter((n) => n.endsWith(".json"))
    .sort()
    .map((n) => JSON.parse(readFileSync(path.join(folder, n), "utf8")) as unknown);
}

/** The character's own rows, then the folder's for the kinds they hold none of. */
function demoCharacterRows(id: string, kinds: readonly string[]): unknown[] | null {
  const own = demoRows(id);
  if (own === null) return null;
  if (id !== DEMO_CHARACTER && id !== `${DEMO_CHARACTER}-13`) return own;
  const held = new Set(own.map((r) => (isRecord(r) ? r.kind : null)));
  // A page kind the character's rows lack was not synced: the folder's row is
  // another save's.
  const extra = fixtureRows().filter(
    (r) => isRecord(r) && typeof r.kind === "string" && kinds.includes(r.kind) && !held.has(r.kind) && !isPageKind(r.kind),
  );
  return [...own, ...extra];
}

// ─── supabase ───────────────────────────────────────────────────────────────

/** One character's reports of these kinds; `id` is a demo slug or the character's uuid. */
export async function getCharacterReports<K extends ReportKind>(
  id: string,
  kinds: readonly K[],
  deps: StoreDeps<K> = {},
): Promise<ReportsResult<K>> {
  if (!supabaseConfig(deps.env ?? process.env)) {
    const rows = demoCharacterRows(id, kinds);
    return rows ? { kind: "ok", reports: loadRows(rows, kinds, deps.checks) } : { kind: "not-found" };
  }
  const got = await characterRows(id, kinds, deps);
  return got.kind === "ok" ? { kind: "ok", reports: loadRows(got.rows, kinds, deps.checks) } : got;
}

/**
 * The newest report of each kind across the player's characters, for what
 * belongs to the computer and not to one character (doctor, snapshots,
 * prices).
 */
export async function getPlayerReports<K extends ReportKind>(
  kinds: readonly K[],
  deps: StoreDeps<K> = {},
): Promise<ReportsResult<K>> {
  if (!supabaseConfig(deps.env ?? process.env)) {
    const rows = demoCharacterRows(DEMO_CHARACTER, kinds) ?? [];
    const held = new Set(rows.map((r) => (isRecord(r) ? r.kind : null)));
    const extra = fixtureRows().filter((r) => isRecord(r) && !held.has(r.kind));
    return { kind: "ok", reports: loadRows([...rows, ...extra], kinds, deps.checks) };
  }
  const got = await playerRows(kinds, deps);
  return got.kind === "ok" ? { kind: "ok", reports: loadRows(got.rows, kinds, deps.checks) } : got;
}
