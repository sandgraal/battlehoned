/**
 * `@gse/core` — the load-bearing package.
 *
 * The public API is fixed from M0-02 so the editor, the wizard and the AI
 * routes can all be written against it. Each entry point below throws
 * `NotImplementedError` naming the ticket that fills it in; the schemas are
 * real today.
 *
 * Nothing in this package touches the DOM, the network or the filesystem.
 */
import { NotImplementedError } from "./errors";
import type { Collection, GseBlock, Macro, Sequence, Variable, Version } from "./schema";
import type { Finding } from "./validator";

export { NotImplementedError } from "./errors";
export {
  MalformedExportError,
  ProtectedContentError,
  SizeLimitError,
  UnknownPrefixError,
} from "./codec/gse3";
export { LegacyDecodeError } from "./codec/legacy/index";
export * from "./schema";
export * from "./compiler";

/** The four things a `!GSE3!` string can carry. */
export type GseObjectKind = "sequence" | "collection" | "variable" | "macro";

/** The decoded model for a kind, unknown keys included. */
export type GseObject = Sequence | Collection | Variable | Macro;

export interface DecodedGseObject {
  kind: GseObjectKind;
  value: GseObject;
  /**
   * Decode-time findings, e.g. ADR-0011 `W_PROTO_KEY_DROPPED` with its path
   * (`docs/GSE_FORMAT.md` §9 "Decode rules"). Never dropped silently.
   */
  findings: Finding[];
}

/**
 * Decode a `!GSE3!` string into the model, preserving every unrecognised key.
 * Unknown `!GSE…` prefixes raise a typed error naming the prefix; `!GSE3!+`
 * (protected content) is refused; legacy pre-3.2.28 strings decode too.
 *
 * @throws NotImplementedError until M1-03.
 */
export function decode(_encoded: string): DecodedGseObject {
  throw new NotImplementedError("M1-03", "decode()");
}

/**
 * Encode a model as a `!GSE3!` string. Integer map keys stay integers,
 * `Actions` stays a CBOR array, no `Checksum` and no `!GSE3!+` is ever
 * produced.
 *
 * @throws NotImplementedError until M1-03.
 */
export function encode(_kind: GseObjectKind, _value: GseObject): string {
  throw new NotImplementedError("M1-03", "encode()");
}

export interface CompileOptions {
  /** `GSEOptions.msClickRate`, in milliseconds. Defaults to 250. */
  clickRateMs?: number;
  /**
   * Spell haste in percent, as GSE reads it when it compiles (out of combat).
   * Used only by `Pause { MS = "GCD" }`: GCD = 1.5 / (1 + haste / 100) seconds
   * (`CharacterFunctions.lua` `GSE.GetGCD`). Defaults to 0.
   */
  hastePercent?: number;
  /**
   * Uniform `[0, 1)` source for `Random` loops. Defaults to `Math.random`;
   * inject a seeded generator for reproducible output.
   */
  random?: () => number;
  /**
   * Resolves an Embed block's `Sequence` to the Version GSE would inline (the
   * named sequence's active version). An unresolved name raises
   * `EmbedNotFoundError`.
   */
  resolveEmbed?: (sequence: string) => Version | undefined;
  /**
   * The assumed result of each If block's `Variable`, keyed by dotted block
   * path; decides which branch `steps` follows. A path with no entry takes the
   * false branch `[2]`, as GSE does for a variable that fails to evaluate. Both
   * branches are always reported in `CompileResult.ifBlocks`.
   */
  ifBranches?: Readonly<Record<string, boolean>>;
  /**
   * The version's integer key in `Sequence.Versions`. When given, version-level
   * findings (`E_STEPS_255`, `W_VERSION_STEPFUNCTION_IGNORED`) carry
   * `blockPath: String(versionKey)`; block paths inside the version stay 1-based
   * and unprefixed. When absent, version-level findings have no `blockPath`
   * (`validate()` passes the key).
   */
  versionKey?: number;
}

/** One compiled step: the stack of macro lines the button fires on that click. */
export interface CompiledStep {
  index: number;
  lines: string[];
  /** Dotted block path each line came from, e.g. `"2.3"`. */
  sources: string[];
}

/**
 * Mirror `Storage.lua` `processAction`: implicit outer `Loop{Repeat=1}`, step
 * functions, Repeat injection into children, Pause expansion, Embed
 * resolution, static If evaluation with both branches reported.
 *
 * @throws NotImplementedError until M1-05.
 */
export function compile(_version: Version, _options?: CompileOptions): CompiledStep[] {
  throw new NotImplementedError("M1-05", "compile()");
}

/**
 * The validator lives in `src/validator/`: `validate`, `ruleCatalogue`, the
 * `Finding` / `ValidationContext` / `ValidationReport` types and the
 * `compileVersion` / `encode` seams. Graded by `tests/validator.test.ts`.
 *
 * `validate` and `ruleCatalogue` throw NotImplementedError until M1-06.
 */
export * from "./validator";

export interface SimulationOptions {
  clicks: number;
  level?: number;
  knownSpells?: ReadonlySet<number>;
}

/**
 * What the button attempts on each click. The simulator does **not** model
 * combat state — GSE cannot read it — and says so in its disclosure.
 */
export interface SimulationResult {
  clicks: { click: number; step: number; attempted: string[] }[];
  /** Everything this simulation deliberately does not model. */
  notModelled: string[];
}

/**
 * @throws NotImplementedError until M1-05.
 */
export function simulate(_compiled: CompiledStep[], _options: SimulationOptions): SimulationResult {
  throw new NotImplementedError("M1-05", "simulate()");
}

/** `MetaData.Dependencies` — sorted arrays, populated on export. */
export interface DependencyScan {
  Variables: string[];
  Sequences: string[];
  Macros: string[];
}

/**
 * The three GSE dependency-scanner patterns plus Embed collection
 * (`Utils.lua:982-1027`). Populate this or GSE loads every variable at login.
 *
 * @throws NotImplementedError until M1-07.
 */
export function scanDependencies(_model: GseObject | GseBlock[]): DependencyScan {
  throw new NotImplementedError("M1-07", "scanDependencies()");
}

/**
 * sha256 of the canonical CBOR encoding — the identity of a Revision.
 * Revisions are immutable, so this has to be deterministic.
 *
 * @throws NotImplementedError until M1-07.
 */
export function contentHash(_model: GseObject): string {
  throw new NotImplementedError("M1-07", "contentHash()");
}
