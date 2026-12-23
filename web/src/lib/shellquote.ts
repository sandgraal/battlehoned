/**
 * Quoting a local `battlehoned` command for the shell the player pastes it into
 * (M26-19). Every page that offers a command to copy builds it here, in two
 * forms: one for a POSIX shell (macOS, Linux: bash, zsh) and one for
 * PowerShell (Windows PowerShell 5.1 and PowerShell 7).
 *
 * Both forms keep the same rules: values from a report go after `--` (a
 * positional) or after `=` (an option's value), never as a word of their own,
 * and a word holding a control, format or separator character (`copySafe`)
 * makes the command one to read, never to copy.
 *
 * **POSIX.** A word is left bare only when it holds letters, digits and
 * `_ . / : @ % + , -`, or when it is an ASCII option `--name=value` whose
 * value holds none of `= : ~` (letters, digits and `_ . / @ % + , -`). Any
 * other `=` is quoted: zsh expands a leading `=cmd` to a path, and with its
 * `magicequalsubst` option it expands what follows an `=` (or a `:` after
 * one) as if it started a word, so `a==ls` or `a=b:=ls` would become a path.
 * `~` is never bare (a leading `~` is a home folder). Anything else is put
 * in single quotes, inside which a POSIX shell treats every character
 * literally except `'` itself, written `'\''`.
 *
 * **PowerShell.** A word is left bare only when it is plainly an ASCII
 * word: it starts with a letter or `_` and holds letters, digits and
 * `_ . / : -`, or it is an option, `-x`, `--name` or `--name=value` with a
 * value of letters, digits and `_ / -`. Anything else is put in single
 * quotes, with `'` doubled to `''`. That rule leaves out, on purpose:
 *
 * - a leading digit or `.`: PowerShell reads `1kb`, `0x10` or `1e3` in
 *   argument mode as a number and passes `1024`, `16` or `1000`;
 * - a leading `@` (splatting), `$` (a variable), `(`, `{`, `&`, `#` (a
 *   comment), `<`, `>`, `|`, `;`, `,` (an array: `a,b` reaches a program as
 *   two arguments) and a backtick (PowerShell's escape character);
 * - a dash word holding `.` or `:`: Windows PowerShell 5.1 splits a bare
 *   `-foo.bar` into two arguments before a native program sees it;
 * - `--` itself: a bare `--` is PowerShell's own end-of-parameters token.
 *   Quoted, `'--'` is an ordinary argument in every version, so `battlehoned`
 *   always receives the `--`;
 * - the dash characters U+2013, U+2014 and U+2015, which PowerShell reads as
 *   `-` when they start a bare word, and the non-ASCII spaces it splits on.
 *
 * Inside single quotes PowerShell expands nothing (`$`, a backtick, `;` are
 * literal), but a few characters are not neutralised there, so a word holding
 * one is refused for PowerShell (`powershellUnsafe`):
 *
 * - the typographic single quotes U+2018 ‘, U+2019 ’, U+201A ‚ and U+201B ‛:
 *   PowerShell's tokenizer treats each as a single quote, so one inside
 *   `'…'` ends the string and the rest of the word becomes code;
 * - the double quote U+0022 `"`: literal in PowerShell's string, but
 *   Windows PowerShell 5.1 and PowerShell before 7.3 pass it to a native
 *   program unescaped, so the program's argument parser drops it or joins
 *   words. (The typographic double quotes U+201C, U+201D and U+201E are
 *   literal inside `'…'` and mean nothing to a program's argument parser,
 *   so they are allowed.);
 * - a backslash at the end of a word: those same versions wrap a word that
 *   holds a space in `"…"` for the program, and a trailing `\` escapes the
 *   closing `"`;
 * - an empty word: those same versions drop an empty argument to a native
 *   program, which would shift the next one into its place;
 * - a word that is exactly `--%`: PowerShell's stop-parsing token, which it
 *   honours for a native program even when quoted (`'--%'`, checked on
 *   PowerShell 7.5): the token is dropped and the rest of the line is passed
 *   on unparsed, so `'My Addon'` reaches the program as two words.
 */

import { copySafe, visible } from "./safetext";

export type Shell = "posix" | "powershell";

export const SHELLS: readonly Shell[] = ["posix", "powershell"];

/** What the switch calls each shell. */
export const SHELL_LABEL: Record<Shell, string> = {
  posix: "macOS or Linux",
  powershell: "Windows PowerShell",
};

const POSIX_BARE = /^[\p{L}\p{N}_./:@%+,-]+$/u;
const POSIX_OPTION = /^--?[A-Za-z0-9][A-Za-z0-9-]*=[A-Za-z0-9_./@%+,-]*$/;

/** One word for a POSIX shell: as it is when safe, else single-quoted. */
export function posixWord(word: string): string {
  if (POSIX_BARE.test(word) || POSIX_OPTION.test(word)) return word;
  return `'${word.replace(/'/g, `'\\''`)}'`;
}

const POWERSHELL_BARE = /^(?:[A-Za-z_][A-Za-z0-9_./:-]*|--?[A-Za-z][A-Za-z0-9-]*(?:=[A-Za-z0-9_/-]+)?)$/;

/** Characters single quotes do not neutralise for PowerShell (see the header). */
const POWERSHELL_UNSAFE = /[‘’‚‛"]/gu;

/** One word for PowerShell: as it is when plainly safe, else single-quoted with `'` doubled. */
export function powershellWord(word: string): string {
  if (POWERSHELL_BARE.test(word)) return word;
  return `'${word.replace(/'/g, "''")}'`;
}

/**
 * What in `word` PowerShell would read differently from the page, as
 * "U+XXXX" codes and short phrases, once each; empty when it may be copied.
 * Control and format characters are `copySafe`'s, and are refused for both
 * shells.
 */
export function powershellUnsafe(word: string): string[] {
  const out = new Set<string>();
  for (const m of word.matchAll(POWERSHELL_UNSAFE)) out.add(code(m[0]));
  if (word === "") out.add("an empty name");
  if (word.endsWith("\\")) out.add("a trailing backslash");
  if (word === "--%") out.add("PowerShell's stop-parsing token --%");
  return [...out];
}

function code(ch: string): string {
  return `U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;
}

/** `visible`, and each PowerShell-unsafe quote written ⟨U+XXXX⟩ too. */
function visibleForPowerShell(word: string): string {
  return visible(word).replace(POWERSHELL_UNSAFE, (ch) => `⟨${code(ch)}⟩`);
}

export const REFUSED_CONTROL =
  "A name in this command holds a control or formatting character (shown as ⟨U+…⟩), which could change what a terminal runs, so the page offers no Copy.";

export const REFUSED_POWERSHELL =
  "A name in this command holds something PowerShell would not pass on as the page shows it (a typographic single quote, a double quote, a trailing backslash, an empty name or the word --%; quotes are shown as ⟨U+…⟩), so the page offers no PowerShell Copy.";

/** One shell's form of a command. */
export interface ShellForm {
  /** The command as it would be run. When `refused` is set, never copy it. */
  text: string;
  /** What the page shows: `text`, or with every unsafe character written ⟨U+XXXX⟩. */
  shown: string;
  /** Why the page offers no Copy for this form; absent when it may be copied. */
  refused?: string;
}

export type ShellForms = Record<Shell, ShellForm>;

/** One command, each word quoted for `shell`. */
export function quoteCommand(shell: Shell, words: readonly string[]): string {
  return words.map(shell === "posix" ? posixWord : powershellWord).join(" ");
}

/**
 * Both forms of one command. A word failing `copySafe` refuses both; a word
 * PowerShell would misread (`powershellUnsafe`) refuses only the PowerShell
 * form.
 */
export function commandForms(words: readonly string[]): ShellForms {
  const posix = quoteCommand("posix", words);
  const powershell = quoteCommand("powershell", words);
  if (!words.every((w) => copySafe(w))) {
    return {
      posix: { text: posix, shown: quoteCommand("posix", words.map(visible)), refused: REFUSED_CONTROL },
      powershell: {
        text: powershell,
        shown: quoteCommand("powershell", words.map(visibleForPowerShell)),
        refused: REFUSED_CONTROL,
      },
    };
  }
  const psBad = words.some((w) => powershellUnsafe(w).length > 0);
  return {
    posix: { text: posix, shown: posix },
    powershell: psBad
      ? {
          text: powershell,
          shown: quoteCommand("powershell", words.map(visibleForPowerShell)),
          refused: REFUSED_POWERSHELL,
        }
      : { text: powershell, shown: powershell },
  };
}

/**
 * The shell a visitor most likely uses, from what the browser says about its
 * system: PowerShell on Windows, a POSIX shell anywhere else or when it says
 * nothing. `platform` is `navigator.userAgentData.platform` where the browser
 * has it, which is the real system even when the user-agent string is not.
 */
export function guessShell({ platform, userAgent }: { platform?: string | null; userAgent?: string | null }): Shell {
  if (platform) return /^windows$/i.test(platform.trim()) ? "powershell" : "posix";
  return userAgent && /\bWindows\b/.test(userAgent) ? "powershell" : "posix";
}

/** Reads a stored choice; anything but a known shell is no choice. */
export function parseShell(value: unknown): Shell | null {
  return value === "posix" || value === "powershell" ? value : null;
}
