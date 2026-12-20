/**
 * Reading the raw macro text a template carries (`everyClick` lines): which
 * slash commands it runs and what each names. The schema uses these to refuse
 * text the game or GSE would mishandle. Nothing here evaluates a macro.
 */

/** Commands whose arguments are spells (or, for a number 13 or 14, an equipment slot). */
const CAST_COMMANDS: ReadonlySet<string> = new Set(["cast", "spell", "castrandom"]);
/** Commands whose arguments are items or equipment slots. */
const USE_COMMANDS: ReadonlySet<string> = new Set(["use", "userandom"]);

/** The trinket equipment slots a template may `/use`. */
export const TRINKET_SLOTS: ReadonlySet<string> = new Set(["13", "14"]);

/** A spell or item argument written as a number, optionally with the `!` no-toggle prefix. */
export const ID_ARGUMENT = /^!?\d+$/;

/**
 * Characters some readers treat as a line break and others do not: carriage
 * return, vertical tab, form feed, NEL (U+0085), LINE SEPARATOR (U+2028) and
 * PARAGRAPH SEPARATOR (U+2029). Macro text may break lines only with `\n`,
 * so a command can never hide on a line one reader sees and another does not.
 */
export const HIDDEN_LINE_BREAK = /[\r\v\f\u0085\u2028\u2029]/;

/** Any line break at all, for text that must stay on one line (a gate). */
export const ANY_LINE_BREAK = /[\n\r\v\f\u0085\u2028\u2029]/;

/**
 * A Unicode format character (general category Cf), which renders as nothing
 * and can hide text: U+00AD, U+200B\u2013U+200F, U+2060\u2013U+2064, U+FEFF and the rest
 * of the category. Refused anywhere in macro text.
 */
export const FORMAT_CHARACTER = /[\p{Cf}\u200b-\u200f\u2060-\u2064\ufeff]/u;

/**
 * How a macro line may start (after spaces or tabs): a slash command, a
 * `#show`/`#showtooltip` directive, a `--` comment or an `=` variable call
 * (`docs/MACRO_CONVENTIONS.md` \u00a71). Anything else is plain text WoW does not
 * run as a command.
 */
const COMMAND_LINE_START = /^[ \t]*(?:\/|#show(?:tooltip)?(?![A-Za-z])|--|=)/;

/** The non-empty lines of a macro text that do not start as a command, directive, comment or variable call. */
export function nonCommandLines(text: string): string[] {
  return text
    .split("\n")
    .filter((line) => !/^[ \t]*$/.test(line) && !COMMAND_LINE_START.test(line));
}

/**
 * A talent conditional with any prefix: `[talent:7/1]`, `[notalent:7/1]`,
 * `[mod:alt,talent:7/1]`. Removed in patch 10.0 (`E_TALENT_COND`).
 */
export const TALENT_CONDITIONAL = /\[[^\]]*talent\s*:/i;

/** `talent:` or `notalent:` inside a gate written without brackets. */
export const TALENT_IN_GATE = /talent\s*:/i;

/** Ground targeting in either spelling: `@cursor` or `target=cursor`. */
export const CURSOR_TARGET = /@\s*cursor\b|\btarget\s*=\s*cursor\b/i;

/**
 * A `known:` or `noknown:` conditional whose value is not a numeric spell id
 * (or ids joined by `/`), in a bracketed conditional or a bare gate.
 */
export const KNOWN_BY_NAME =
  /(?:^|[[,])\s*(?:no)?known\s*:\s*(?!\d+(?:\s*\/\s*\d+)*\s*(?:[,\]]|$))/i;

export interface MacroCommand {
  /** Lower-cased, without the slash. */
  command: string;
  /** Everything after the command word on its line. */
  rest: string;
}

/** The lines of a macro text, split on `\n` only (see `HIDDEN_LINE_BREAK`). */
function macroLines(text: string): string[] {
  return text.split("\n");
}

/**
 * Every slash command in a macro text, one per `\n`-separated line. The match
 * runs to the end of the line whatever it contains (the `s` flag), so a
 * character some reader treats as a line break cannot hide the rest of it.
 */
export function macroCommands(text: string): MacroCommand[] {
  const commands: MacroCommand[] = [];
  for (const line of macroLines(text)) {
    const match = /^\s*\/([A-Za-z]+)\b(.*)$/s.exec(line);
    if (match) commands.push({ command: (match[1] ?? "").toLowerCase(), rest: match[2] ?? "" });
  }
  return commands;
}

/** The clauses of a command's arguments, each with its conditional groups removed. */
function clauses(rest: string): string[] {
  const found: string[] = [];
  for (const clause of rest.split(";")) {
    const body = clause.replace(/^\s*(?:\[[^\]]*\]\s*)*/, "").trim();
    if (body !== "") found.push(body);
  }
  return found;
}

/**
 * The spell or item arguments of every `/cast`, `/spell`, `/use` and their
 * `random` forms in a macro text, on every line: each clause after its
 * conditional groups. `"/cast [mod:alt] !31884; 85256"` →
 * `[{cast, "!31884"}, {cast, "85256"}]`. Other commands contribute nothing.
 */
export function macroArguments(text: string): { command: string; argument: string }[] {
  const found: { command: string; argument: string }[] = [];
  for (const { command, rest } of macroCommands(text)) {
    if (!CAST_COMMANDS.has(command) && !USE_COMMANDS.has(command)) continue;
    for (const body of clauses(rest)) {
      const parts = command.endsWith("random") ? body.split(",") : [body];
      for (const part of parts) {
        const argument = part.trim();
        if (argument !== "") found.push({ command, argument });
      }
    }
  }
  return found;
}

/**
 * Arguments in the other positions that take a spell name: `#show` and
 * `#showtooltip` directives and `/cancelaura`. They press nothing, so they
 * are not in `macroPressedIds`, but a template writes them as ids or not at all.
 */
export function nameableArguments(text: string): string[] {
  const found: string[] = [];
  for (const line of macroLines(text)) {
    const directive = /^\s*#show(?:tooltip)?\b(.*)$/is.exec(line);
    const cancel = /^\s*\/cancelaura\b(.*)$/is.exec(line);
    const rest = directive?.[1] ?? cancel?.[1];
    if (rest !== undefined) found.push(...clauses(rest));
  }
  return found;
}

const bare = (argument: string): string => argument.replace(/^!/, "");

/** True for `/cast`, `/spell` and `/castrandom`. */
export function isCastCommand(command: string): boolean {
  return CAST_COMMANDS.has(command);
}

/** True for `/use` and `/userandom`. */
export function isUseCommand(command: string): boolean {
  return USE_COMMANDS.has(command);
}

/** The spell ids a macro text casts with `/cast`, `/spell` or `/castrandom`. */
export function macroSpellIds(text: string): number[] {
  return macroArguments(text)
    .filter(({ command, argument }) => isCastCommand(command) && ID_ARGUMENT.test(argument))
    .map(({ argument }) => Number(bare(argument)));
}

/**
 * Every number a macro text presses, through `/cast` or `/use`. A `/use` of
 * a spell id still presses that id, so the excluded-spell check reads this.
 */
export function macroPressedIds(text: string): number[] {
  return macroArguments(text)
    .filter(({ argument }) => ID_ARGUMENT.test(argument))
    .map(({ argument }) => Number(bare(argument)));
}

/**
 * Arguments that are not ids, in every position that takes a spell or item:
 * cast and use commands, `#show`/`#showtooltip` and `/cancelaura`.
 */
export function namedArguments(text: string): string[] {
  return [
    ...macroArguments(text).map(({ argument }) => argument),
    ...nameableArguments(text),
  ].filter((argument) => !ID_ARGUMENT.test(argument));
}

/** `/cast 13` or `/cast 14`: a trinket slot through a cast command (`E_ITEM_VIA_CAST`). */
export function castsTrinketSlot(text: string): boolean {
  return macroArguments(text).some(
    ({ command, argument }) => isCastCommand(command) && TRINKET_SLOTS.has(bare(argument)),
  );
}

/**
 * A `/use` whose argument is not a trinket slot: a spell id through `/use`
 * (`E_SPELL_VIA_USE`) or an item id, which belongs to one character's bags
 * and not to a template.
 */
export function usesNonTrinket(text: string): boolean {
  return macroArguments(text).some(
    ({ command, argument }) => isUseCommand(command) && !TRINKET_SLOTS.has(bare(argument)),
  );
}
