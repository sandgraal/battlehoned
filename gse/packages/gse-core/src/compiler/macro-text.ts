/**
 * Macro-text helpers mirroring `GSE/API/StringFunctions.lua` and
 * `Storage.lua` `GSE.CompileMacroText` at 942d137.
 *
 * Nothing here evaluates a `=`-prefixed GSE variable: that is Lua run inside
 * the game, out of combat, and the simulator keeps such lines verbatim.
 */

/** `GSE.SplitMeIntoLines` — `gsub("(.-)\r?\n")`, then the remainder. */
export function splitLines(text: string): string[] {
  return text.split(/\r?\n/);
}

/** `SHOWTOOLTIP_DIRECTIVE` / `SHOW_DIRECTIVE` (`StringFunctions.lua:117-118`). */
const SHOW_DIRECTIVE = /^\s*#show(?:tooltip)?\s*(.*?)\s*$/;

/**
 * `GSE.IsMacroTextBody`: the first character GSE acts on — of the first line
 * that is neither blank nor a `#showtooltip` / `#show` directive — is `/`.
 * Anything else is the name of an in-game macro, or a `=`-prefixed variable.
 */
export function isMacroTextBody(text: string): boolean {
  if (text === "") return false;
  for (const line of splitLines(text)) {
    if (SHOW_DIRECTIVE.test(line)) continue;
    const trimmed = line.replace(/^\s+/, "");
    if (trimmed !== "") return trimmed.startsWith("/");
  }
  return false;
}

/** `^%s*%-%-` — a Lua-style comment line, stripped by `CompileMacroText`. */
const COMMENT_LINE = /^\s*--/;

/**
 * `GSE.CompileMacroText(text, TranslatorMode.String)` without translation:
 * comment lines become empty, empty lines are dropped, the rest are joined
 * with `"\n"`. A whitespace-only line is not empty to `GSE.isEmpty` and is
 * kept, as upstream keeps it.
 *
 * Spell ids are left as written: translating them to names needs a resolver
 * (`translate/`, M1-07) and would change the measured length.
 */
export function compileMacroText(text: string): string[] {
  const lines: string[] = [];
  for (const line of splitLines(text)) {
    if (COMMENT_LINE.test(line)) continue;
    if (line === "") continue;
    lines.push(line);
  }
  return lines;
}
