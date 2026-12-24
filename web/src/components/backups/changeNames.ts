/**
 * What a change battlehoned made is called here (M31-15). The journal and the
 * backup taken before each change are labelled by the command that made it
 * ("guard pre-write: addon install lab"); a player reads what the change was.
 * The raw label stays in the page's "In a terminal" and "Details".
 */

const PRE_WRITE = "guard pre-write: ";

/** The labels the site knows, by how they start. The first that fits wins. */
const KNOWN: readonly (readonly [RegExp, string | ((m: RegExpExecArray) => string)])[] = [
  [/^move to the new name$/, "moving your files to the app's new name"],
  [/^addon install /, "installing or updating the Battlehoned addon"],
  [/^addon remove /, "removing the Battlehoned addon"],
  [/^addons install( |$)/, "installing or updating addons"],
  [/^addons /, "a change to your addons"],
  // `--apply` or `--proposal`, then the character's "<realm folder>/<character folder>".
  [/^(?:sync apply|binds(?: \w+)?|macros(?: \w+)?) --(?:apply|proposal)(?: (.*))?$/, (m) => keysWords(m[1])],
  [/^macros fix /, "a macro fix"],
  [/^cvar set /, "a game setting change"],
  [/^profile apply (\S+)/, (m) => `applying the saved profile ${m[1] ?? ""}`],
  [/^restore /, "restoring a backup"],
  [/^sv /, "a change to your addons' saved data"],
  [/^crew /, "a change to your crew notes"],
  [/^undo: /, "an undo"],
];

/** "a change to Sandgraal's keys or macros": the character's first name, from its folder's. */
function keysWords(who: string | undefined): string {
  const name = who?.includes("/") ? who.slice(who.lastIndexOf("/") + 1).split("-")[0] : "";
  return name ? `a change to ${name}'s keys or macros` : "a change to your keys or macros";
}

/** The change in a player's words, or null when the site does not know the label. */
export function changeWords(label: string): string | null {
  for (const [start, words] of KNOWN) {
    const m = start.exec(label);
    if (m) return typeof words === "string" ? words : words(m);
  }
  return null;
}

/**
 * A backup's label as shown: a player's own as it is, a saved profile by its
 * name, an automatic one by the change it came before.
 */
export function backupLabel(label: string): string {
  const profile = /^(deleted-)?profile:(\S+)/.exec(label);
  if (profile) return `${profile[1] ? "Deleted profile" : "Saved profile"} ${profile[2] ?? ""}`;
  if (!label.startsWith(PRE_WRITE)) return label;
  const words = changeWords(label.slice(PRE_WRITE.length));
  return words === null ? "Automatic backup before a change" : `Before: ${words}`;
}
