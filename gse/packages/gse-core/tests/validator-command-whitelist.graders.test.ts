/**
 * M1-13T (FIX 1) — graders for the validator slash-command whitelist.
 *
 * The owner's real macro bundle (a genuine GSE 3.3.33 client export, embedded
 * as `OWNER_BUNDLE` in `tests/helpers/m1-12-collection-captures.ts`) carries
 * two commands the validator currently rejects with `E_UNKNOWN_COMMAND`:
 *
 *   - `/script DecursiveRootTable.Dcr:Println('No spell available')` (Decursive)
 *   - `/stopspelltarget` (the Rescue macro)
 *
 * Both are valid WoW macro slash commands per warcraft.wiki.gg *Macro commands*,
 * which `docs/MACRO_CONVENTIONS.md` §1 names as the **source** for the whitelist.
 * `/script` is the alias of `/run` (runs Lua); `/stopspelltarget` clears the
 * spell-targeting cursor. Neither is in the §1 list today, so the validator
 * flags a real, importable macro as invalid. FIX 1 adds both to the whitelist.
 *
 * Grounding: `docs/MACRO_CONVENTIONS.md` §1 (the whitelist and its cited
 * warcraft.wiki.gg source) plus the two real lines above. No warning rule for
 * `/script` is asserted — §4 defines none, and this grader does not invent one.
 *
 * These graders make no wire-format claim; they build a small sequence in the
 * `docs/GSE_FORMAT.md` §2 shape and run `validate()`. Nothing here decodes or
 * encodes an export except the real-capture grounding control, which decodes
 * `OWNER_BUNDLE` to show where the requirement came from.
 *
 * To activate (M1-13): `it.fails.each(` → `it.each(`, `it.fails(` → `it(`.
 * The `/notacommand` control and the real-capture grounding stay `it(`.
 */
import { describe, expect, it } from "vitest";

import {
  decode,
  validate,
  type Finding,
  type GseBlock,
  type GseObject,
  type Sequence,
  type ValidationContext,
  type ValidationReport,
  type ValidatorSeams,
  type Version,
} from "../src/index";
import { OWNER_BUNDLE } from "./helpers/m1-12-collection-captures";

// ---------------------------------------------------------------------------
// Minimal model + runner (docs/GSE_FORMAT.md §2 shape)
// ---------------------------------------------------------------------------

const BASE_META: Record<string, unknown> = {
  Name: "Grader",
  Author: "Fixture@Realm",
  SpecID: 62,
  Default: 1,
  GSEVersion: 3300,
  Dependencies: { Variables: [], Sequences: [], Macros: [] },
};

const macroBlock = (text: string): GseBlock =>
  ({ Type: "Action", type: "macro", macro: text }) as unknown as GseBlock;

function sequenceWithLine(line: string): Sequence {
  const versions: Record<string, Version> = {
    "1": { Label: "Default", Actions: [macroBlock(line)] } as unknown as Version,
  };
  return { MetaData: { ...BASE_META }, Versions: versions, WeakAuras: {} } as unknown as Sequence;
}

const BASE_CONTEXT: ValidationContext = {
  gameVersion: "12.1.0",
  clickRateMs: 250,
  source: "editor",
};

/** A short, valid `!GSE3!`-looking string so the export-length rules never fire. */
const SHORT_EXPORT = `!GSE3!${"A".repeat(94)}`;

function run(
  model: GseObject,
  seams: ValidatorSeams = { encode: () => SHORT_EXPORT },
): ValidationReport {
  return validate(model, BASE_CONTEXT, seams);
}

const errorIds = (report: ValidationReport): string[] => report.errors.map((f) => f.ruleId);
const unknownCommandFindings = (report: ValidationReport): Finding[] =>
  report.errors.filter((f) => f.ruleId === "E_UNKNOWN_COMMAND");

/** Every string anywhere in a decoded model, for the real-capture provenance check. */
function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out);
  else if (value !== null && typeof value === "object")
    for (const v of Object.values(value)) collectStrings(v, out);
  return out;
}

// The exact lines as they appear in the owner's real 3.3.33 export (OWNER_BUNDLE).
const REAL_SCRIPT_LINE = "/script DecursiveRootTable.Dcr:Println('No spell available')";
const REAL_STOPSPELLTARGET_LINE = "/stopspelltarget";

describe("M1-13 FIX 1 — /script and /stopspelltarget on the §1 whitelist", () => {
  // Behaviour: each real command line validates with no E_UNKNOWN_COMMAND.
  it.each([[REAL_SCRIPT_LINE], [REAL_STOPSPELLTARGET_LINE]] as [string][])(
    "%j does not raise E_UNKNOWN_COMMAND (M1-13)",
    (line) => {
      expect(errorIds(run(sequenceWithLine(line)))).not.toContain("E_UNKNOWN_COMMAND");
    },
  );

  // Same two commands, minimal payloads, so the claim is about the command
  // token and not the specific Lua/args in the real lines.
  it.each([["/script UIErrorsFrame:Clear()"], ["/stopspelltarget"]] as [string][])(
    "%j (minimal form) does not raise E_UNKNOWN_COMMAND (M1-13)",
    (line) => {
      expect(errorIds(run(sequenceWithLine(line)))).not.toContain("E_UNKNOWN_COMMAND");
    },
  );

  // Positive control (stays `it(`): a genuinely unknown command still errors,
  // and the finding is E_UNKNOWN_COMMAND at the block's 1-based path — so the
  // rule is intact and the graders above are not passing by disabling it.
  it("a genuinely unknown command still raises E_UNKNOWN_COMMAND at blockPath 1", () => {
    const hits = unknownCommandFindings(run(sequenceWithLine("/notacommand 42")));
    expect(hits.map((f) => f.blockPath)).toContain("1");
    expect(hits.some((f) => /\/notacommand/.test(f.message))).toBe(true);
  });

  // Real-capture grounding (stays `it(`): the two commands come from the
  // owner's genuine 3.3.33 export, not from a constructed example. Decode it
  // and confirm both lines are present in the macro corpus. (A pure
  // provenance check: it does not run the validator over the whole
  // collection, which would couple to unrelated members such as the Embed in
  // FixtureAllBlocks.)
  it("OWNER_BUNDLE (real 3.3.33 export) carries /script and /stopspelltarget lines", () => {
    const text = collectStrings(decode(OWNER_BUNDLE).value).join("\n");
    expect(text).toContain(REAL_SCRIPT_LINE);
    expect(new RegExp("(^|\\n)/stopspelltarget(\\n|$)").test(text)).toBe(true);
  });
});
