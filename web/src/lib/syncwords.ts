/**
 * The words of every "not synced yet" empty state: which scope a panel is
 * fed by and the two commands that turn it on and send. One place, so no page
 * words it differently (M27-33).
 */

import { BATTLEHONED, afterCommand } from "./command";

export type SyncScope = "reports" | "matches" | "gear_talents" | "crew";

/** What each scope carries, in the words of `battlehoned sync scopes --help`. */
export const SCOPE_WHAT: Record<SyncScope, string> = {
  reports:
    "the reports scope, which sends the --json report of each read command the site's pages show (gear_talents is a smaller snapshot and does not fill these panels)",
  matches: "the matches scope, which sends your match figures, results, who killed you and your record against each opponent and class",
  gear_talents: "the gear_talents scope, which sends level, class, item ids, enchants, gems and the talent string",
  crew: "the crew scope, which sends your crew book, with the ratings and notes you wrote, private to you (no other scope includes it)",
};

/** Said once under the commands: only the first send ever, or --show, asks. */
export const FIRST_SEND =
  "battlehoned sync --show prints everything it would send and asks for a yes first. Plain battlehoned sync sends what your scopes allow right away, except the very first send, which always asks.";

/** What the names download is, said once. */
export const TABLES_WHAT =
  "This report is built from game tables. Running it once on your computer downloads them, once per game version, from wago.tools (no personal data is sent) and prints the report; until they are there, a sync leaves this report out.";

/** The report kinds a sync builds only from game tables already downloaded (`--cached-only`). */
const NEEDS_TABLES: ReadonlySet<string> = new Set(["char twink"]);

/** Whether a sync leaves this report out until `battlehoned char upgrades` has run once. */
export function needsTables(kind: string): boolean {
  return NEEDS_TABLES.has(kind);
}

/** The `--character` value: the folder the page knows, or the placeholder NAME. */
export function characterArg(character: string | null | undefined): string {
  const c = character?.trim();
  return c ? c : "NAME";
}

/** `battlehoned sync scopes --character NAME --on <scope>`, as words. */
export function scopeWords(scope: SyncScope, character: string | null | undefined): string[] {
  return [...BATTLEHONED, "sync", "scopes", "--character", characterArg(character), "--on", scope];
}

/** `battlehoned sync --show`, as words: always prints the packet and asks. */
export function sendWords(): string[] {
  return [...BATTLEHONED, "sync", "--show"];
}

/** `battlehoned char upgrades --character <folder>`, as words: it downloads its own game tables. */
export function tablesWords(character: string | null | undefined): string[] {
  return [...BATTLEHONED, "char", "upgrades", "--character", characterArg(character)];
}

/** The one sentence saying which scope a panel needs. */
export function fedBy(subject: string, scope: SyncScope): string {
  return `${subject} is fed by ${SCOPE_WHAT[scope]}.`;
}

/** The commands whose report is built from what the lab-addon recorded. */
const NEEDS_ADDON: ReadonlySet<string> = new Set([
  "binds coach",
  "char advise",
  "char gear",
  "char history",
  "char kept",
  "char model",
  "char sim-export",
  "char simc",
  "char spells",
  "char twink",
  "char upgrades",
  "talents char",
]);

/** Whether a command (`[...BATTLEHONED, "char", "gear"]`, or `"char gear"`) reads the lab-addon's record. */
export function needsAddon(command: string | readonly string[]): boolean {
  const words = typeof command === "string" ? command.split(" ") : command;
  return NEEDS_ADDON.has((afterCommand(words) ?? words).slice(0, 2).join(" "));
}
