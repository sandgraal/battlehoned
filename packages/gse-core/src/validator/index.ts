/**
 * The validator — `docs/MACRO_CONVENTIONS.md` §4 and
 * `docs/IMPLEMENTATION_PLAN.md` §5–§6.
 *
 * `validate(model, ctx)` runs the `E_…` / `W_…` rule catalogue. Nothing
 * reaches a copy button without passing it. The graders are
 * `tests/validator.test.ts` (M1-06T); every function below that throws is a
 * seam M1-06 fills in.
 *
 * The validator never loads game data itself. What it needs to know about a
 * spell or an item — its name, whether it triggers the global cooldown, what
 * role a rotation template gives it — is passed in by the caller (the wizard
 * from `@gse/wow-data` and `@gse/rotations`, the editor from its resolver).
 * None of it describes combat state: GSE cannot read combat state, and no
 * rule here pretends it can.
 */
import type { CompileResult } from "../compiler";
import { NotImplementedError } from "../errors";
import type { CompileOptions, GseObject, GseObjectKind } from "../index";
import type { Version } from "../schema";

export type FindingSeverity = "error" | "warning";

/**
 * A validator finding. `ruleId` is documented in `docs/MACRO_CONVENTIONS.md` §4.
 *
 * Shape (§4, decided 2026-09-14): a finding that belongs to one version carries
 * `versionKey`, and its `blockPath` stays inside that version; sequence-level
 * findings omit `versionKey`. Model and decode findings carry the
 * `docs/GSE_FORMAT.md` §9 `path` instead of a `blockPath`.
 */
export interface Finding {
  ruleId: string;
  severity: FindingSeverity;
  /**
   * Dotted, 1-based block path inside the version when the finding belongs to
   * one block, as GSE builds it in `Storage.lua` `processAction`: `"2"` is
   * `Actions[2]`, `"2.3"` its third child, and an If block appends `.1` / `.2`
   * for the branch before the child index (`"1.2.1"`).
   */
  blockPath?: string;
  /** The integer `Versions` key of the version this finding belongs to. Absent on sequence-level findings. */
  versionKey?: number;
  /**
   * `docs/GSE_FORMAT.md` §9 path into the model, for model and decode findings:
   * object keys verbatim, array indices 0-based, dot-separated, e.g.
   * `"Versions.1.KeyPress.0.__proto__"`.
   */
  path?: string;
  message: string;
  fix?: string;
}

/**
 * Out-of-combat classifications a rotation template or the game data gives a
 * spell. Never runtime state.
 */
export type SpellTag =
  "interrupt" | "defensive" | "external" | "raid-cooldown" | "major-cooldown" | "toggle";

export interface SpellFacts {
  name: string;
  /** `true` if casting it triggers the global cooldown; `false` marks an off-GCD ability. */
  gcd?: boolean;
  tags?: readonly SpellTag[];
  /**
   * Template metadata for `E_CASTSEQ_GEN_SPENDER`: the resource this spell
   * builds or spends. A generator and a spender pair when `kind` matches.
   */
  resource?: { kind: string; role: "generator" | "spender" };
}

export interface ItemFacts {
  name: string;
}

/** Where the model came from — the `Revision.source` vocabulary (plan §5). */
export type ModelSource = "editor" | "wizard" | "ai" | "import";

export interface ValidationContext {
  gameVersion: string;
  /** The character level being validated for. Absent means unknown, not max level. */
  level?: number;
  /** Spell ids known at `level` for the target spec. */
  knownSpells?: ReadonlySet<number>;
  /** `GSEOptions.msClickRate`, in milliseconds; passed through to `compileVersion()`. */
  clickRateMs?: number;
  /** Facts about the spell ids the model may reference. */
  spells?: ReadonlyMap<number, SpellFacts>;
  /** Item ids the model may reference. */
  items?: ReadonlyMap<number, ItemFacts>;
  /** The target spec channels spells (`W_CHANNEL_NO_NOCHANNELING`). */
  channellingSpec?: boolean;
  /** `W_CHECKSUM_PRESENT` applies to what we authored, not to imports. */
  source?: ModelSource;
  /**
   * The findings raised while decoding this model (`decode(…).findings` or
   * `parseWithFindings(…).findings`), e.g. ADR-0011 `W_PROTO_KEY_DROPPED` with
   * its §9 `path`. `validate()` re-reports them unchanged so the report is
   * complete (`docs/MACRO_CONVENTIONS.md` §4, decided 2026-09-14).
   */
  importFindings?: readonly Finding[];
}

export interface ValidationReport {
  errors: Finding[];
  warnings: Finding[];
  /** Per version key: `compileVersion(version, { versionKey, … }).stepCount`, as returned. */
  stepCount: Record<string, number>;
  /**
   * Per version key: `compileVersion(version, { versionKey, … }).blockLengths`
   * as returned (keyed by dotted block path inside that version), never
   * remeasured by the validator.
   */
  blockLengths: Record<string, Record<string, number>>;
  exportLength: number;
}

/**
 * Injection points. `stepCount`, `blockLengths`, `E_STEPS_255`, `E_BLOCK_255`
 * and `E_EMPTY_VERSION` come from `compileVersion`, which `validate()` calls
 * for each version with that version's integer `versionKey`; `exportLength`
 * and `W_OVER_DISCORD` / `W_OVER_DISCORD_NITRO` come from `encode`. Both
 * default to this package's own `compileVersion()` and `encode()`.
 */
export interface ValidatorSeams {
  compileVersion?: (version: Version, options?: CompileOptions) => CompileResult;
  encode?: (kind: GseObjectKind, value: GseObject) => string;
}

/** One catalogue entry. The set must equal the `docs/MACRO_CONVENTIONS.md` §4 tables exactly. */
export interface RuleDescriptor {
  id: string;
  severity: FindingSeverity;
}

/**
 * Every rule id the validator can report, with its severity.
 *
 * @throws NotImplementedError until M1-06.
 */
export function ruleCatalogue(): readonly RuleDescriptor[] {
  throw new NotImplementedError("M1-06", "ruleCatalogue()");
}

/**
 * Run the rule catalogue. Nothing reaches a copy button without passing this.
 *
 * @throws NotImplementedError until M1-06.
 */
export function validate(
  _model: GseObject,
  _context: ValidationContext,
  _seams?: ValidatorSeams,
): ValidationReport {
  throw new NotImplementedError("M1-06", "validate()");
}
