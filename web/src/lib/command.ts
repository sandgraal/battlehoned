/**
 * How every command the site offers to copy starts: the installed `battlehoned`
 * (the first release under that name has every command the site offers).
 * Change it here, once.
 */
export const BATTLEHONED = ["battlehoned"] as const;

/**
 * The words a command can start with where the site reads one: up to release
 * 0.7.0 the command was `wowlab`, and reports and lines made then still say so.
 */
const COMMAND_WORDS: readonly string[] = ["battlehoned", "wowlab"];

/** The words after the program's name, or null when `words` starts with no name of it. */
export function afterCommand(words: readonly string[]): string[] | null {
  return words[0] !== undefined && COMMAND_WORDS.includes(words[0]) ? words.slice(1) : null;
}

/**
 * The command a report kind is the `--json` report of, as a player types and
 * reads it. A kind is its command's words, but for `char twink`: the database
 * stores that kind under its first name, and the command is `char upgrades`.
 */
export function kindCommand(kind: string): string {
  return `${BATTLEHONED.join(" ")} ${kind === "char twink" ? "char upgrades" : kind}`;
}
