/**
 * `@gse/core` — the load-bearing package.
 *
 * The public API is fixed from M0-02 so the editor, the wizard and the AI
 * routes can all be written against it. An entry point that is still a stub
 * throws `NotImplementedError` naming the ticket that fills it in; the
 * schemas, the `!GSE3!` codec (M1-03), the dependency scanner and
 * `contentHash` (M1-07) are real.
 *
 * Nothing in this package touches the DOM, the network or the filesystem.
 */
import { decodeGse3, encodeGse3 } from "./codec/gse3";
import { contentHash as computeContentHash } from "./content-hash";
import { compileVersion } from "./compiler";
import { NotImplementedError } from "./errors";
import type { Collection, Macro, Sequence, Variable, Version } from "./schema";
import type { Finding } from "./validator";

export { NotImplementedError } from "./errors";
export {
  EMITTED_GSE_VERSION,
  MalformedExportError,
  MAX_ENCODED_CHARS,
  MAX_INFLATED_BYTES,
  ProtectedContentError,
  SizeLimitError,
  UnknownPrefixError,
} from "./codec/gse3";
export {
  buildCollection,
  type BuildCollectionOptions,
  type BuiltCollection,
  type CollectionMembers,
} from "./codec/collection";
export {
  AceSerializerError,
  decodeLegacy,
  LegacyDecodeError,
  LegacyInputSizeError,
  LegacyOutputCapError,
  UnknownCompressionMethodError,
  type LegacyDecodeOptions,
  type LegacyDecodeResult,
  type LegacyFormat,
  type LegacyGseModel,
} from "./codec/legacy/index";
export { type DependencyScan, scanDependencies } from "./dependencies";
export * from "./schema";
export * from "./compiler";
export * from "./translate";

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
 * The rules per layer are in `docs/GSE_FORMAT.md` §9 and `src/codec/gse3.ts`.
 *
 * @throws SizeLimitError over 1,048,576 characters, or over 4 MiB inflated.
 * @throws UnknownPrefixError for a `!GSE…!` prefix other than `!GSE3!`.
 * @throws ProtectedContentError for `!GSE3!+`, at the top or nested.
 * @throws MalformedExportError for a malformed Base64, DEFLATE, CBOR or model layer.
 * @throws CborDepthError, CborItemLimitError past the CBOR nesting / item caps.
 * @throws ReservedNameError for a Collection member named `__proto__`.
 * @throws LegacyDecodeError (or a subclass) on the legacy path; a GSE 2
 *   (`MacroVersions`) record is `MalformedExportError` carrying the conversion hint.
 */
export function decode(encoded: string): DecodedGseObject {
  return decodeGse3(encoded);
}

/**
 * Encode a model as a `!GSE3!` string. Integer map keys stay integers,
 * `Actions` stays a CBOR array, no `Checksum` and no `!GSE3!+` is ever
 * produced; `GSEVersion` is 3300 and `Dependencies` come from
 * `scanDependencies`.
 *
 * @throws ProtectedContentError for a `!GSE3!+` string anywhere or a Lua-truthy `noExport`.
 * @throws TypeError for a value that is not plain model data or fails its schema.
 * @throws SizeLimitError for output over 1,048,576 characters.
 */
export function encode(kind: GseObjectKind, value: GseObject): string {
  return encodeGse3(kind, value);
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

/**
 * One compiled step: the stack of macro lines the button fires on that click.
 * A Pause click has no lines and one source, the Pause block.
 */
export interface CompiledStep {
  /** 1-based position in the compiled list. */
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
 * Exactly `compileVersion(version, options).steps`; use `compileVersion` for
 * the step count, block lengths, findings and the Pause and If reports.
 *
 * @throws EmbedNotFoundError, EmbedCycleError, CompileBudgetError as `compileVersion` does.
 */
export function compile(version: Version, options?: CompileOptions): CompiledStep[] {
  return compileVersion(version, options).steps;
}

/**
 * The validator lives in `src/validator/`: `validate`, `ruleCatalogue`, the
 * `Finding` / `ValidationContext` / `ValidationReport` types and the
 * `compileVersion` / `encode` seams. Graded by `tests/validator.test.ts`.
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

/**
 * sha256 of the canonical CBOR encoding — the identity of a Revision.
 * Revisions are immutable, so this has to be deterministic: canonical CBOR
 * emits map keys in bytewise order, so key insertion order never moves the
 * digest (`src/content-hash.ts`).
 */
export function contentHash(model: GseObject): string {
  return computeContentHash(model);
}
