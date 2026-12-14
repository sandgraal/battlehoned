/**
 * The `--json` reports the addons page reads (M26-14), as the generated
 * report types of M26-11 (`src/generated/reports.ts`) describe them.
 *
 * A synced report is the player's own upload, so the page does not trust it
 * to match: `Loose<T>` makes every field optional and nullable, all the way
 * down, and `lib/addons.ts` reads each field through a guard. The shapes
 * and names are the generated ones.
 */

import type {
  AddonCheck,
  AddonHealth,
  AddonsCheckReport,
  AddonsCrashesReport,
  AddonsErrorsReport,
  AddonsReport,
  AddonsScanReport,
  AddonsUpdatesReport,
  AddonsUsageReport,
  Check,
  CrashReport,
  ErrorGroup as GeneratedErrorGroup,
  SavedVariablesFile,
  SvListReport as GeneratedSvListReport,
  TocCheck as GeneratedTocCheck,
} from "@/generated/reports";

/** `T` with every field optional and nullable, at every depth. */
export type Loose<T> = T extends readonly (infer U)[]
  ? Loose<U>[]
  : T extends object
    ? { [K in keyof T]?: Loose<T[K]> | null }
    : T;

export type ListReport = Loose<AddonsReport>;
export type CheckReport = Loose<AddonsCheckReport>;
export type CheckedAddon = Loose<AddonCheck>;
export type TocCheck = Loose<GeneratedTocCheck>;
export type ScanReport = Loose<AddonsScanReport>;
export type ScannedAddon = Loose<AddonHealth>;
export type CrashesReport = Loose<AddonsCrashesReport>;
export type CrashFile = Loose<CrashReport>;
export type ErrorsReport = Loose<AddonsErrorsReport>;
export type ErrorGroup = Loose<GeneratedErrorGroup>;
export type KeptError = NonNullable<NonNullable<ErrorGroup["errors"]>[number]>;
export type UsageReport = Loose<AddonsUsageReport>;
export type UpdatesReport = Loose<AddonsUpdatesReport>;
export type UpdateCheck = Loose<Check>;
export type SvListReport = Loose<GeneratedSvListReport>;
/** One file of `sv list`, or one failure of `sv list --unreadable`. */
export type SavedFile = Loose<SavedVariablesFile> & { kind?: string | null; reason?: string | null };
export type OrphansReport = SvListReport;
export type UnreadableReport = SvListReport;

/** Every addons report synced for one game folder; null when none was. */
export interface FlavorReports {
  flavor: string;
  list: ListReport | null;
  check: CheckReport | null;
  scan: ScanReport | null;
  crashes: CrashesReport | null;
  errors: ErrorsReport | null;
  usage: UsageReport | null;
  updates: UpdatesReport | null;
  svList: SvListReport | null;
  orphans: OrphansReport | null;
  unreadable: UnreadableReport | null;
}

/**
 * The report kinds this page reads, by M26-11's names for them
 * (`syncpacket.REPORT_MODELS`, branch m26/11-reports), each with the key
 * it is held under here.
 */
export const REPORT_KEYS = {
  "addons list": "list",
  "addons check": "check",
  "addons scan": "scan",
  "addons crashes": "crashes",
  "addons errors": "errors",
  "addons usage": "usage",
  "addons updates": "updates",
  "sv list": "svList",
  "sv list --orphans": "orphans",
  "sv list --unreadable": "unreadable",
} as const;

export type ReportKind = keyof typeof REPORT_KEYS;
export type ReportKey = (typeof REPORT_KEYS)[ReportKind];

export const REPORT_KIND_OF = Object.fromEntries(
  Object.entries(REPORT_KEYS).map(([kind, key]) => [key, kind]),
) as Record<ReportKey, ReportKind>;

/** The local command (its words) that prints each report, for "not synced yet". */
export const REPORT_COMMANDS: Record<ReportKey, string[]> = {
  list: ["addons", "list"],
  check: ["addons", "check"],
  scan: ["addons", "scan"],
  crashes: ["addons", "crashes"],
  errors: ["addons", "errors"],
  usage: ["addons", "usage"],
  updates: ["addons", "updates", "--all"],
  svList: ["sv", "list"],
  orphans: ["sv", "list", "--orphans"],
  unreadable: ["sv", "list", "--unreadable"],
};
