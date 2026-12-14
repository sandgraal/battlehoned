/**
 * Where the addons page's reports come from (M26-14).
 *
 * - demo: the reports in `web/fixtures/reports/addons-*.json`, printed by the
 *   local commands against the repository's captured installs (see
 *   `fixtures/README.md`).
 * - supabase: M26-11's private `reports` table, read with the player's own
 *   session. Until sign-in (M26-09) there is no session, so nothing private
 *   is read and the page says so.
 */

import betaCheck from "../../fixtures/reports/addons-beta-check.json";
import betaCrashes from "../../fixtures/reports/addons-beta-crashes.json";
import betaErrors from "../../fixtures/reports/addons-beta-errors.json";
import betaList from "../../fixtures/reports/addons-beta-list.json";
import betaOrphans from "../../fixtures/reports/addons-beta-orphans.json";
import betaScan from "../../fixtures/reports/addons-beta-scan.json";
import betaUnreadable from "../../fixtures/reports/addons-beta-unreadable.json";
import betaUpdates from "../../fixtures/reports/addons-beta-updates.json";
import betaUsage from "../../fixtures/reports/addons-beta-usage.json";
import check from "../../fixtures/reports/addons-check.json";
import crashes from "../../fixtures/reports/addons-crashes.json";
import errors from "../../fixtures/reports/addons-errors.json";
import list from "../../fixtures/reports/addons-list.json";
import orphans from "../../fixtures/reports/addons-orphans.json";
import scan from "../../fixtures/reports/addons-scan.json";
import unreadable from "../../fixtures/reports/addons-unreadable.json";
import updates from "../../fixtures/reports/addons-updates.json";
import usage from "../../fixtures/reports/addons-usage.json";
import type { FlavorReports, ReportKind } from "./addons-types";
import { REPORT_KINDS } from "./addons-types";
import type { DataMode } from "./data";

export type AddonsResult =
  | { kind: "ok"; flavors: FlavorReports[]; syncedAt: string | null }
  | { kind: "signed-out" };

/** One synced report: its kind and the body the local command printed. */
export interface SyncedReport {
  kind: string;
  body: unknown;
}

/** The kind a report row names, as `addons-<kind>`, `addons <kind>` or `<kind>`. */
export function reportKind(name: string): ReportKind | null {
  const bare = name.replace(/^addons[-_ ]/, "").replace(/^sv[-_ ]list[-_ ]/, "");
  return (REPORT_KINDS as readonly string[]).includes(bare) ? (bare as ReportKind) : null;
}

function flavorOf(body: unknown): string | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const f = (body as Record<string, unknown>).flavor_folder;
  return typeof f === "string" && f !== "" ? f : null;
}

/**
 * Groups reports by the game folder each names, one `FlavorReports` per
 * folder, in the order first seen. A report of an unknown kind, or one that
 * names no folder, is left out; a later report of a kind replaces an
 * earlier one.
 */
export function groupReports(reports: SyncedReport[]): FlavorReports[] {
  const byFlavor = new Map<string, FlavorReports>();
  for (const report of reports) {
    const kind = reportKind(report.kind);
    const flavor = flavorOf(report.body);
    if (kind === null || flavor === null) continue;
    let held = byFlavor.get(flavor);
    if (!held) {
      held = {
        flavor,
        list: null,
        check: null,
        scan: null,
        crashes: null,
        errors: null,
        usage: null,
        updates: null,
        orphans: null,
        unreadable: null,
      };
      byFlavor.set(flavor, held);
    }
    // The body's shape is checked field by field where it is read (lib/addons.ts).
    (held as unknown as Record<ReportKind, unknown>)[kind] = report.body;
  }
  return [...byFlavor.values()];
}

/** The demo fixtures, as a sync would have sent them. */
export const DEMO_REPORTS: SyncedReport[] = [
  { kind: "list", body: list },
  { kind: "check", body: check },
  { kind: "scan", body: scan },
  { kind: "crashes", body: crashes },
  { kind: "errors", body: errors },
  { kind: "usage", body: usage },
  { kind: "updates", body: updates },
  { kind: "orphans", body: orphans },
  { kind: "unreadable", body: unreadable },
  { kind: "list", body: betaList },
  { kind: "check", body: betaCheck },
  { kind: "scan", body: betaScan },
  { kind: "crashes", body: betaCrashes },
  { kind: "errors", body: betaErrors },
  { kind: "usage", body: betaUsage },
  { kind: "updates", body: betaUpdates },
  { kind: "orphans", body: betaOrphans },
  { kind: "unreadable", body: betaUnreadable },
];

/** When the demo's reports were made (fixtures/README.md). */
export const DEMO_SYNCED_AT = "2026-12-14T00:08:00Z";

export function getAddons(mode: DataMode): Promise<AddonsResult> {
  if (mode === "demo") {
    return Promise.resolve({ kind: "ok", flavors: groupReports(DEMO_REPORTS), syncedAt: DEMO_SYNCED_AT });
  }
  // No session exists until Battle.net sign-in (M26-09), and the reports
  // table is M26-11's: nothing private is read without both.
  return Promise.resolve({ kind: "signed-out" });
}
