/**
 * What a change battlehoned made is called here (M31-15). The journal and the
 * backup taken before each change are labelled by the command that made it
 * ("guard pre-write: addon install lab"); a player reads what the change was.
 * The raw label stays in the page's "In a terminal" and "Details".
 */

const PRE_WRITE = "guard pre-write: ";

/** The labels the site knows, by how they start. The first that fits wins. */
const KNOWN: readonly (readonly [RegExp, string])[] = [
  [/^move to the new name$/, "moving your files to the app's new name"],
  [/^addon install /, "installing the lab-addon"],
  [/^addon remove /, "removing the lab-addon"],
  [/^addons install( |$)/, "installing or updating addons"],
  [/^addons /, "a change to your addons"],
  [/^(sync apply|binds( \w+)?|macros( \w+)?) --(apply|proposal)( |$)/, "a change to your keys or macros"],
  [/^macros fix /, "a macro fix"],
  [/^cvar set /, "a game setting change"],
  [/^profile apply /, "applying a saved profile"],
  [/^restore /, "restoring a backup"],
  [/^sv /, "a change to your addons' saved data"],
  [/^crew /, "a change to your crew notes"],
  [/^undo: /, "an undo"],
];

/** The change in a player's words, or null when the site does not know the label. */
export function changeWords(label: string): string | null {
  return KNOWN.find(([start]) => start.test(label))?.[1] ?? null;
}

/** A backup's label as shown: a player's own as it is, an automatic one by the change it came before. */
export function backupLabel(label: string): string {
  if (!label.startsWith(PRE_WRITE)) return label;
  const words = changeWords(label.slice(PRE_WRITE.length));
  return words === null ? "Automatic backup before a change" : `Before: ${words}`;
}
