/**
 * The words of every "not synced yet" empty state: which scope a panel is
 * fed by and the two commands that turn it on and send. One place, so no page
 * words it differently (M27-33).
 */

export type SyncScope = "reports" | "matches" | "gear_talents";

/** What each scope carries, in the words of `wowlab sync scopes --help`. */
export const SCOPE_WHAT: Record<SyncScope, string> = {
  reports:
    "the reports scope, which sends the --json report of each read command the site's pages show (gear_talents is a smaller snapshot and does not fill these panels)",
  matches: "the matches scope, which sends your match figures, results, who killed you and your record against each opponent and class",
  gear_talents: "the gear_talents scope, which sends level, class, item ids, enchants, gems and the talent string",
};

/** Said once under the commands: the first send shows the packet and asks. */
export const FIRST_SEND =
  "The first send shows you everything it would send and asks for a yes; nothing goes until you say it.";

/** The `--character` value: the folder the page knows, or the placeholder NAME. */
export function characterArg(character: string | null | undefined): string {
  const c = character?.trim();
  return c ? c : "NAME";
}

/** `wowlab sync scopes --character NAME --on <scope>`, as words. */
export function scopeWords(scope: SyncScope, character: string | null | undefined): string[] {
  return ["wowlab", "sync", "scopes", "--character", characterArg(character), "--on", scope];
}

/** `wowlab sync`, as words. */
export function sendWords(): string[] {
  return ["wowlab", "sync"];
}

/** The one sentence saying which scope a panel needs. */
export function fedBy(subject: string, scope: SyncScope): string {
  return `${subject} is fed by ${SCOPE_WHAT[scope]}.`;
}
