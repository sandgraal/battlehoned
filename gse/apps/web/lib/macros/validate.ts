/**
 * Plain-macro validation (M12-01, ADR-0016).
 *
 * The syntax check **reuses `@gse/core`'s macro-line validation** — the same
 * slash-command and conditional whitelists the sequence editor and the wizard
 * validate against (`docs/MACRO_CONVENTIONS.md` §1–§2). We do not re-implement
 * the whitelists here, and we do not route through the GSE codec: a plain macro
 * is not a GSE object.
 *
 * How the reuse works without the codec: `validate()` walks a macro-shaped
 * model's `text` through the same `checkMacroLines` pass GSE macros use, then
 * (for GSE creations) encodes it to measure the export length. We hand it an
 * `encode` seam that returns `""`, so **no `!GSE3!` encoding ever runs** — the
 * seam is the whole point. We keep only the *errors* it reports (the syntax
 * problems that apply to any WoW macro: unknown command, unknown/removed
 * conditional, malformed bracket group). The sequence-body *warnings*
 * (chat-in-body, spell-name-vs-id, channel clipping) are framed for a repeating
 * one-button sequence and do not describe a plain macro, so we do not surface
 * them — "reusing macro-line validation where it applies" (the ticket).
 *
 * The 255-character limit is WoW's own per-macro cap (`docs/MACRO_CONVENTIONS.md`
 * §0). GSE's `E_BLOCK_255` measures a *compiled* block; a plain macro is not
 * compiled, so the whole-body cap is checked here with a distinct id.
 *
 * Honesty (hard invariant): the errors we surface include GSE-core's own
 * `E_UNKNOWN_CONDITIONAL` message, which states plainly that macro conditionals
 * cannot express cooldowns, buffs, health, resources or enemy count. Nothing
 * here implies a `[condition]` reacts to combat state.
 */
import { validate } from "@gse/core";

import { MACRO_CHARACTER_LIMIT, type PlainMacro } from "./types";

export type MacroFindingSeverity = "error";

/** A validation problem in a plain macro's text. */
export interface MacroFinding {
  /** GSE-core rule id (`E_UNKNOWN_COMMAND`, …) or the web-layer `E_MACRO_255`. */
  ruleId: string;
  severity: MacroFindingSeverity;
  message: string;
  fix?: string;
}

export interface MacroValidation {
  findings: MacroFinding[];
  characterCount: number;
  overLimit: boolean;
  /** No errors and within the character limit. */
  valid: boolean;
}

/** The web-layer id for a plain macro whose whole body exceeds WoW's 255-character cap. */
export const MACRO_LIMIT_RULE_ID = "E_MACRO_255";

/**
 * Validate a plain macro's text. `gameVersion` is passed to `@gse/core` for
 * message context only; no level or known-spell set is supplied, so the
 * level-dependent `/castsequence` checks are skipped rather than guessed.
 */
export function validatePlainMacroBody(body: string, gameVersion: string): MacroValidation {
  // Reuse the shared macro-line validation. The `encode` seam short-circuits
  // the `!GSE3!` encoder: a plain macro is never routed through the codec.
  const report = validate(
    { objectType: "MACRO", text: body } as never,
    { gameVersion },
    { encode: () => "" },
  );

  const findings: MacroFinding[] = report.errors.map((error) => {
    const finding: MacroFinding = {
      ruleId: error.ruleId,
      severity: "error",
      message: error.message,
    };
    if (error.fix !== undefined) finding.fix = error.fix;
    return finding;
  });

  const characterCount = body.length;
  const overLimit = characterCount > MACRO_CHARACTER_LIMIT;
  if (overLimit) {
    findings.push({
      ruleId: MACRO_LIMIT_RULE_ID,
      severity: "error",
      message: `This macro is ${characterCount} characters; WoW allows ${MACRO_CHARACTER_LIMIT} per macro and will not save a longer one.`,
      fix: `Remove ${characterCount - MACRO_CHARACTER_LIMIT} character(s), or split the macro in two.`,
    });
  }

  return {
    findings,
    characterCount,
    overLimit,
    valid: findings.length === 0,
  };
}

/** Validate an existing macro record. */
export function validatePlainMacro(macro: PlainMacro, gameVersion: string): MacroValidation {
  return validatePlainMacroBody(macro.body, gameVersion);
}
