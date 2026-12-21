/**
 * The validator — `docs/MACRO_CONVENTIONS.md` §4 and
 * `docs/IMPLEMENTATION_PLAN.md` §5–§6.
 *
 * `validate(model, ctx)` runs the `E_…` / `W_…` rule catalogue. Nothing
 * reaches a copy button without passing it: the editor, the wizard and the
 * AI proposals all go through here, and AI output is untrusted input until
 * it has. The graders are `tests/validator.test.ts` (M1-06T).
 *
 * The validator never loads game data itself. What it needs to know about a
 * spell or an item — its name, whether it triggers the global cooldown, what
 * role a rotation template gives it — is passed in by the caller (the wizard
 * from `@gse/wow-data` and `@gse/rotations`, the editor from its resolver).
 * None of it describes combat state: GSE cannot read combat state, and no
 * rule here pretends it can.
 *
 * Layout: `catalogue.ts` is the rule list, `macro-lines.ts` reads macro text,
 * `rules.ts` walks a model, `sink.ts` collects findings once per location.
 */
import { compileVersion, type CompileResult } from "../compiler";
import { encode, type CompileOptions, type GseObject, type GseObjectKind } from "../index";
import type { Sequence, Version } from "../schema";
import { RULE_CATALOGUE } from "./catalogue";
import { emptyScan, walkMacro, walkSequence, walkVariable, type WalkScan } from "./rules";
import { Sink } from "./sink";

export type FindingSeverity = "error" | "warning";

/**
 * A validator finding. `ruleId` is documented in `docs/MACRO_CONVENTIONS.md` §4.
 *
 * Shape (§4, decided 2026-09-14): a finding that belongs to one version carries
 * `versionKey`, and its `blockPath` stays inside that version; sequence-level
 * findings omit `versionKey`. Model and decode findings carry the
 * `docs/GSE_FORMAT.md` §9 `path` instead of a `blockPath`. A finding about a
 * member of a Collection carries `path` naming the member (`Sequences.<name>`,
 * `Macros.<name>.text`) alongside any `versionKey` and `blockPath` inside it.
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
  /**
   * Passed through to `compileVersion()` for Embed blocks. Without it an
   * Embed that names a sequence raises the compiler's `EmbedNotFoundError`
   * from `validate()`: there is no rule id for an unresolvable embed, and the
   * validator does not guess.
   */
  resolveEmbed?: CompileOptions["resolveEmbed"];
}

export interface ValidationReport {
  errors: Finding[];
  warnings: Finding[];
  /**
   * Per version key: `compileVersion(version, { versionKey, … }).stepCount`, as
   * returned. For a Collection the key is `<sequence name>.<version key>`.
   */
  stepCount: Record<string, number>;
  /**
   * Per version key: `compileVersion(version, { versionKey, … }).blockLengths`
   * as returned (keyed by dotted block path inside that version), never
   * remeasured by the validator. Keyed like `stepCount`.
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

/** Every rule id the validator can report, with its severity, in §4 table order. */
export function ruleCatalogue(): readonly RuleDescriptor[] {
  return RULE_CATALOGUE.map((rule) => ({ ...rule }));
}

/** Discord's message limits, in characters: free accounts and Nitro. */
export const DISCORD_MESSAGE_LIMIT = 2000;
export const DISCORD_NITRO_MESSAGE_LIMIT = 4000;

/** Click rates below this skip spells (`docs/MACRO_CONVENTIONS.md` §3). */
export const CLICK_RATE_FLOOR_MS = 100;

type Rec = Record<string, unknown>;

function isRecord(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Which of the four kinds a model is, from its shape: `objectType` when a
 * Variable or Macro carries it, then the structural keys of a Sequence
 * (`Versions`, `MetaData`) and a Collection (`Sequences`, `Variables`,
 * `Macros`, `ElementCount`), then a Variable's `funct` and a Macro's `text`.
 */
export function kindOf(model: GseObject): GseObjectKind {
  const record = model as Rec;
  if (record["objectType"] === "VARIABLE") return "variable";
  if (record["objectType"] === "MACRO") return "macro";
  if (Object.hasOwn(record, "Versions") || Object.hasOwn(record, "MetaData")) return "sequence";
  for (const key of ["Sequences", "Variables", "Macros", "ElementCount"]) {
    if (Object.hasOwn(record, key)) return "collection";
  }
  if (Object.hasOwn(record, "funct")) return "variable";
  if (Object.hasOwn(record, "text")) return "macro";
  return "sequence";
}

/** GSE 3.2 / WoW 11.0: a `/click` into a sequence works only when the sequence has no macro-type blocks. */
function checkClicksIntoMacroBlocks(
  sink: Sink,
  scans: ReadonlyMap<string, WalkScan>,
  clicks: readonly {
    from: string;
    target: string;
    scan: WalkScan;
    where: WalkScan["clicks"][number]["where"];
  }[],
): void {
  for (const click of clicks) {
    const target = scans.get(click.target);
    if (target === undefined || target.macroBlocks.length === 0) continue;
    const where = { ...click.where, path: click.from };
    sink.emit(
      "E_CLICK_INTO_MACRO_BLOCKS",
      where,
      `/click ${click.target} points at a sequence that contains macro-type blocks (${target.macroBlocks.join(", ")}). Since GSE 3.2 for WoW 11.0 a /click into such a sequence fails (docs/MACRO_CONVENTIONS.md §5.2).`,
      `Rebuild the macro-type blocks of ${click.target} as spell, item, pet or toy blocks, or bind the sequence directly instead of clicking it from a macro.`,
    );
  }
}

/**
 * A Collection: `E_RESERVED_NAME` over the three member records, then every
 * Sequence, Macro and Variable member through its own walk with findings
 * scoped to `Sequences.<name>` etc., then the cross-member
 * `E_CLICK_INTO_MACRO_BLOCKS`.
 */
function validateCollection(
  model: Rec,
  ctx: ValidationContext,
  sink: Sink,
  scan: WalkScan,
  compile: NonNullable<ValidatorSeams["compileVersion"]>,
  report: Pick<ValidationReport, "stepCount" | "blockLengths">,
): void {
  const sequenceScans = new Map<string, WalkScan>();
  const clicks: {
    from: string;
    target: string;
    scan: WalkScan;
    where: WalkScan["clicks"][number]["where"];
  }[] = [];
  for (const record of ["Sequences", "Variables", "Macros"] as const) {
    const members = model[record];
    if (!isRecord(members)) continue;
    for (const [name, member] of Object.entries(members)) {
      if (name === "__proto__") {
        sink.emit(
          "E_RESERVED_NAME",
          { path: `${record}.__proto__` },
          `A ${record} member cannot be named "__proto__" (ADR-0011): the name is reserved in the model and the member would be lost or misread.`,
          "Rename the member; constructor and prototype are names GSE allows.",
        );
        continue;
      }
      if (!isRecord(member)) continue;
      const memberScan = emptyScan();
      const scoped = sink.scoped(`${record}.${name}`);
      if (record === "Sequences") {
        const result = walkSequence(
          member as unknown as Sequence,
          ctx,
          scoped,
          memberScan,
          compile,
        );
        for (const [key, count] of Object.entries(result.stepCount))
          report.stepCount[`${name}.${key}`] = count;
        for (const [key, lengths] of Object.entries(result.blockLengths))
          report.blockLengths[`${name}.${key}`] = lengths;
        sequenceScans.set(name, memberScan);
      } else if (record === "Macros") {
        walkMacro(member, ctx, scoped, memberScan);
      } else {
        walkVariable(member, ctx, scoped, memberScan);
      }
      if (memberScan.levelChecksSkipped) scan.levelChecksSkipped = true;
      for (const click of memberScan.clicks) {
        clicks.push({
          from: `${record}.${name}`,
          target: click.target,
          scan: memberScan,
          where: click.where,
        });
      }
    }
  }
  checkClicksIntoMacroBlocks(sink, sequenceScans, clicks);
}

/**
 * Run the rule catalogue over a Sequence, Collection, Variable or Macro.
 * Nothing reaches a copy button without passing this.
 *
 * Import findings in `context.importFindings` are re-reported unchanged. The
 * compiler's findings are taken as returned (with `versionKey` added and the
 * version-level `blockPath` dropped for the §4 version-level ids), the
 * validator's own follow, and each (rule id, versionKey, blockPath or path) is
 * reported once.
 *
 * @throws the compiler's `EmbedNotFoundError`, `EmbedCycleError` or `CompileBudgetError` when a version cannot be compiled.
 * @throws whatever `encode()` throws when the model cannot be encoded.
 */
export function validate(
  model: GseObject,
  context: ValidationContext,
  seams: ValidatorSeams = {},
): ValidationReport {
  const compile = seams.compileVersion ?? compileVersion;
  const encodeModel = seams.encode ?? encode;
  const kind = kindOf(model);
  const sink = new Sink();
  const scan = emptyScan();
  const report: ValidationReport = {
    errors: sink.errors,
    warnings: sink.warnings,
    stepCount: {},
    blockLengths: {},
    exportLength: 0,
  };

  for (const finding of context.importFindings ?? []) sink.raw(finding);

  if (context.clickRateMs !== undefined && context.clickRateMs < CLICK_RATE_FLOOR_MS) {
    sink.emit(
      "W_CLICK_RATE_LOW",
      {},
      `The click rate is ${context.clickRateMs} ms. Below ${CLICK_RATE_FLOOR_MS} ms the game drops presses and spells are skipped, and every Pause is computed against this rate.`,
      `Set GSE's MS Click Rate to ${CLICK_RATE_FLOOR_MS}–${250} ms to match the key repeater (docs/MACRO_CONVENTIONS.md §3).`,
    );
  }

  const record = model as Rec;
  switch (kind) {
    case "sequence": {
      const result = walkSequence(model as Sequence, context, sink, scan, compile);
      report.stepCount = result.stepCount;
      report.blockLengths = result.blockLengths;
      break;
    }
    case "collection":
      validateCollection(record, context, sink, scan, compile, report);
      break;
    case "macro":
      walkMacro(record, context, sink, scan);
      break;
    case "variable":
      walkVariable(record, context, sink, scan);
      break;
  }

  if (scan.levelChecksSkipped) {
    sink.emit(
      "W_NO_LEVEL_CONTEXT",
      {},
      "Validation ran without a character level and its known spells, so the level-dependent rules (E_CASTSEQ_UNKNOWN_SPELL, unlock-level checks) were skipped rather than passed.",
      "Validate again with the level and the spells known at it to check the /castsequence lines.",
    );
  }

  const exported = encodeModel(kind, model);
  report.exportLength = exported.length;
  if (report.exportLength > DISCORD_NITRO_MESSAGE_LIMIT) {
    sink.emit(
      "W_OVER_DISCORD_NITRO",
      {},
      `The export string is ${report.exportLength} characters, over Discord's ${DISCORD_NITRO_MESSAGE_LIMIT}-character Nitro message limit; it cannot be pasted as one message even with Nitro.`,
      "Share it as a file or a link, or split the collection into smaller exports.",
    );
  } else if (report.exportLength > DISCORD_MESSAGE_LIMIT) {
    sink.emit(
      "W_OVER_DISCORD",
      {},
      `The export string is ${report.exportLength} characters, over Discord's ${DISCORD_MESSAGE_LIMIT}-character message limit for accounts without Nitro.`,
      "Share it as a file or a link if the recipient has no Nitro.",
    );
  }
  return report;
}
