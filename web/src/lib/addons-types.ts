/**
 * The `--json` reports the addons page reads, as the local commands print
 * them: `addons list`, `check`, `scan`, `crashes`, `errors`, `usage` and
 * `updates`, and `sv list --orphans` / `--unreadable` (M26-14).
 *
 * Interim and local to this page: M26-11 generates the report types from the
 * Pydantic models into `src/generated/reports.ts`, and these give way to
 * them. Only the fields the page reads are named. Every field is optional or
 * nullable here because a synced report is the player's own upload, not
 * trusted to be well formed: `lib/addons.ts` reads each one through a guard.
 */

export interface TocCheck {
  file?: string;
  error?: string | null;
  title?: string | null;
  interface?: string | null;
  interface_versions?: number[];
  /** "matches", "differs", "none" or "unread". */
  interface_status?: string;
  version?: string | null;
  partial?: boolean;
}

export interface CharacterState {
  account?: string;
  realm_folder?: string;
  character_folder?: string;
  state?: string;
  enabled?: boolean | null;
}

export interface CheckedAddon {
  name?: string;
  path?: string;
  blizzard?: boolean;
  /** "single", "depends_on_game_type", "no_toc", … */
  selection?: string;
  tocs?: TocCheck[];
  counted_tocs?: string[];
  out_of_date?: boolean;
  no_toc_for_client?: boolean;
  missing_dependencies?: string[];
  unloadable_dependencies?: string[];
  characters?: CharacterState[];
}

export interface AddonsTxtRead {
  path?: string;
  account?: string;
  realm_folder?: string;
  character_folder?: string;
  error?: string | null;
}

export interface CheckReport {
  flavor_folder?: string;
  check?: {
    client_version?: string | null;
    client_interface?: number | null;
    addons?: CheckedAddon[];
    addons_txt?: AddonsTxtRead[];
  };
  notes?: string[];
}

export interface FolderSize {
  folder?: string;
  files?: number;
  bytes?: number | null;
  /** The newest file time on disk, in nanoseconds since the epoch. */
  changed_ns?: number | null;
  complete?: boolean;
}

export interface SourceClaim {
  manager?: string;
  record_id?: string;
}

export interface SourceFolder {
  folder?: string;
  claims?: SourceClaim[];
  unclaimed?: boolean | null;
  lab_addon?: boolean;
}

export interface SourceRecord {
  manager?: string;
  record_id?: string;
  provider?: string | null;
  provider_known?: boolean;
}

export interface ListReport {
  flavor_folder?: string;
  sizes?: FolderSize[];
  sources?: { folders?: SourceFolder[]; records?: SourceRecord[] };
}

export interface ScanFlag {
  kind?: string;
  file?: string;
  line?: number | null;
  detail?: string;
}

export interface ScannedAddon {
  name?: string;
  files_scanned?: number;
  counts?: Record<string, number>;
  flags?: ScanFlag[];
  not_scanned?: { file?: string; reason?: string }[];
  walk_incomplete?: boolean;
}

export interface ScanReport {
  flavor_folder?: string;
  scan?: {
    addons?: ScannedAddon[];
    api?: { state?: string; reason?: string | null } | null;
  };
  notes?: string[];
}

export interface CrashText {
  exception?: string | null;
  process_id?: number | null;
  unclassified?: number;
  tail_lines?: number;
}

export interface CrashFile {
  file?: string;
  time?: string | null;
  name_process_id?: number | null;
  state?: string;
  detail?: string | null;
  text?: CrashText | null;
}

export interface CrashesReport {
  flavor_folder?: string;
  crashes?: {
    folder_state?: string;
    folder_detail?: string | null;
    reports?: CrashFile[];
    left_out?: number;
    not_read?: number;
  };
}

export interface KeptError {
  message?: string;
  stack?: string | null;
  file?: string | null;
  line?: number | null;
  count?: number;
  first_seen?: number | null;
  last_seen?: number | null;
  clipped?: boolean;
  characters?: string[];
}

export interface ErrorGroup {
  addon?: string;
  count?: number;
  errors?: KeptError[];
  interface?: boolean;
}

export interface ErrorRecord {
  character?: string;
  state?: string;
  handler?: string | null;
}

export interface ErrorsReport {
  flavor_folder?: string;
  errors?: { groups?: ErrorGroup[]; records?: ErrorRecord[] };
}

export interface UsageRow {
  name?: string;
  kib?: number;
  peak_kib?: number;
  cpu_ms_per_minute?: number | null;
}

export interface UsageReport {
  flavor_folder?: string;
  usage?: {
    character?: string | null;
    on?: boolean;
    cpu?: string | null;
    cpu_absent?: string | null;
    last_at?: number | null;
    samples?: number;
    addons?: UsageRow[];
  };
}

export interface ReleaseInfo {
  tag?: string;
  name?: string | null;
  published_at?: string | null;
  page_url?: string | null;
}

export interface UpdateCheck {
  folders?: string[];
  installed?: string[];
  repo?: { repo?: string; found_by?: string } | null;
  other_source?: string | null;
  state?: string;
  latest?: ReleaseInfo | null;
  newer_prerelease?: ReleaseInfo | null;
}

export interface UpdatesReport {
  flavor_folder?: string;
  checks?: UpdateCheck[];
}

export interface SavedFile {
  path?: string;
  scope?: string;
  addon?: string;
  blizzard?: boolean;
  backup?: boolean;
  size?: number | null;
  kind?: string;
  reason?: string;
}

export interface OrphansReport {
  flavor_folder?: string;
  orphans?: boolean;
  files?: SavedFile[];
}

export interface UnreadableReport {
  flavor_folder?: string;
  unreadable?: boolean;
  read_failures?: SavedFile[];
}

export interface SvListReport {
  flavor_folder?: string;
  files?: SavedFile[];
}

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
