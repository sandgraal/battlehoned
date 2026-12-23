/**
 * Where the addons page's reports come from (M26-14).
 *
 * - demo: M26-11's `ReportItem` rows (`{type, kind, character,
 *   schema_version, synced_at, body}`), as `battlehoned sync` sends them: its
 *   `web/fixtures/reports/` for `_forever_`, and this page's own
 *   `web/fixtures/addons/` for a second game folder, `_classic_beta_`
 *   (`web/fixtures/addons/README.md`).
 * - supabase: M26-11's private `reports` table, read with the player's own
 *   session (`player.ts`); without one nothing is read and the page says so.
 */

import betaCheck from "../../fixtures/addons/addons-beta-check.json";
import betaCrashes from "../../fixtures/addons/addons-beta-crashes.json";
import betaErrors from "../../fixtures/addons/addons-beta-errors.json";
import betaList from "../../fixtures/addons/addons-beta-list.json";
import betaScan from "../../fixtures/addons/addons-beta-scan.json";
import betaSvList from "../../fixtures/addons/addons-beta-sv-list.json";
import betaOrphans from "../../fixtures/addons/addons-beta-sv-list--orphans.json";
import betaUnreadable from "../../fixtures/addons/addons-beta-sv-list--unreadable.json";
import betaUpdates from "../../fixtures/addons/addons-beta-updates.json";
import betaUsage from "../../fixtures/addons/addons-beta-usage.json";
import check from "../../fixtures/reports/addons-check.json";
import crashes from "../../fixtures/reports/addons-crashes.json";
import errors from "../../fixtures/reports/addons-errors.json";
import list from "../../fixtures/reports/addons-list.json";
import scan from "../../fixtures/reports/addons-scan.json";
import updates from "../../fixtures/reports/addons-updates.json";
import usage from "../../fixtures/reports/addons-usage.json";
import svList from "../../fixtures/reports/sv-list.json";
import orphans from "../../fixtures/reports/sv-list--orphans.json";
import unreadable from "../../fixtures/reports/sv-list--unreadable.json";
import type { FlavorReports, ReportKey, ReportKind } from "./addons-types";
import { REPORT_KEYS } from "./addons-types";
import type { DataMode } from "./data";
import { playerRows, type PlayerDeps } from "./player";

export type AddonsResult =
  | { kind: "ok"; flavors: FlavorReports[]; syncedAt: string | null }
  | { kind: "signed-out" };

/** One synced report: its kind (M26-11's name), its body, and when it came. */
export interface SyncedReport {
  kind: string;
  body: unknown;
  syncedAt?: string | null;
}

const KEYS = new Map<string, ReportKey>(Object.entries(REPORT_KEYS));

/** The key a report kind is held under; null for a kind this page does not read. */
export function reportKey(kind: string): ReportKey | null {
  return KEYS.get(kind) ?? null;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * A report as M26-11 stores it, a `ReportItem` (`{type: "report", kind,
 * synced_at, body}`); or a bare body, with the kind it was printed by.
 */
export function fromItem(item: unknown, kind?: ReportKind): SyncedReport | null {
  if (isObj(item) && item.type === "report" && typeof item.kind === "string") {
    return {
      kind: item.kind,
      body: item.body,
      syncedAt: typeof item.synced_at === "string" ? item.synced_at : null,
    };
  }
  return kind ? { kind, body: item } : null;
}

function flavorOf(body: unknown): string | null {
  if (!isObj(body)) return null;
  const f = body.flavor_folder;
  return typeof f === "string" && f !== "" ? f : null;
}

function emptyReports(flavor: string): FlavorReports {
  return {
    flavor,
    list: null,
    check: null,
    scan: null,
    crashes: null,
    errors: null,
    usage: null,
    updates: null,
    svList: null,
    orphans: null,
    unreadable: null,
  };
}

/**
 * Groups reports by the game folder each names, one `FlavorReports` per
 * folder, in the order first seen. A report of a kind this page does not
 * read, or one that names no folder, is left out; a later report of a kind
 * replaces an earlier one.
 */
export function groupReports(reports: SyncedReport[]): FlavorReports[] {
  const byFlavor = new Map<string, FlavorReports>();
  for (const report of reports) {
    const key = reportKey(report.kind);
    const flavor = flavorOf(report.body);
    if (key === null || flavor === null) continue;
    let held = byFlavor.get(flavor);
    if (!held) {
      held = emptyReports(flavor);
      byFlavor.set(flavor, held);
    }
    // The body's shape is checked field by field where it is read (lib/addons.ts).
    (held as unknown as Record<ReportKey, unknown>)[key] = report.body;
  }
  return [...byFlavor.values()];
}

/** The newest `synced_at` among the reports, else `fallback`. */
export function newestSync(reports: SyncedReport[], fallback: string | null): string | null {
  const times = reports
    .map((r) => r.syncedAt)
    .filter((t): t is string => typeof t === "string" && !Number.isNaN(Date.parse(t)));
  if (!times.length) return fallback;
  return times.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
}

/** The demo fixtures, as a sync would have sent them. */
export const DEMO_REPORTS: SyncedReport[] = [
  fromItem(list),
  fromItem(check),
  fromItem(scan),
  fromItem(crashes),
  fromItem(errors),
  fromItem(usage),
  fromItem(updates),
  fromItem(svList),
  fromItem(orphans),
  fromItem(unreadable),
  fromItem(betaList),
  fromItem(betaCheck),
  fromItem(betaScan),
  fromItem(betaCrashes),
  fromItem(betaErrors),
  fromItem(betaUsage),
  fromItem(betaUpdates),
  fromItem(betaSvList),
  fromItem(betaOrphans),
  fromItem(betaUnreadable),
].filter((r): r is SyncedReport => r !== null);

/**
 * When the demo's reports count as synced if none says. Every fixture is a
 * `ReportItem` with its own `synced_at`, and the newest of those wins; this
 * is the fallback for a report without one (the day `web/fixtures/addons/`
 * was printed).
 */
export const DEMO_SYNCED_AT = "2026-12-14T00:08:00Z";

/** Database rows as reports, oldest first, so the newest of a kind and game folder is kept. */
function fromRows(rows: unknown[]): SyncedReport[] {
  return rows
    .flatMap((row) =>
      isObj(row) && typeof row.kind === "string" && typeof row.synced_at === "string" && !Number.isNaN(Date.parse(row.synced_at))
        ? [{ kind: row.kind, body: row.body, syncedAt: row.synced_at }]
        : [],
    )
    .sort((a, b) => Date.parse(a.syncedAt) - Date.parse(b.syncedAt));
}

export async function getAddons(mode: DataMode, deps: PlayerDeps = {}): Promise<AddonsResult> {
  if (mode === "demo") {
    return {
      kind: "ok",
      flavors: groupReports(DEMO_REPORTS),
      syncedAt: newestSync(DEMO_REPORTS, DEMO_SYNCED_AT),
    };
  }
  const got = await playerRows([...KEYS.keys()], deps);
  if (got.kind !== "ok") return got;
  const reports = fromRows(got.rows);
  return { kind: "ok", flavors: groupReports(reports), syncedAt: newestSync(reports, null) };
}
