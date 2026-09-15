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
import { contentHash as computeContentHash } from "./content-hash";
import { compileVersion } from "./compiler";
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

/** `MetaData.Dependencies` — sorted, deduplicated arrays, populated on export. */
export interface DependencyScan {
  Variables: string[];
  Sequences: string[];
  Macros: string[];
}

/**
 * The GSE dependency-scanner patterns (`docs/GSE_FORMAT.md` §4.1,
 * `Utils.lua:982-1027`), transcribed from the Lua patterns:
 *
 * - `GSE%.V%[["'](.-)["']%]` — `GSE.V["Name"]` / `GSE.V['Name']` → a Variable.
 * - `GSE%.V%.([%w_]+)%s*%(` — `GSE.V.Name()` (whitespace before `(` allowed) → a Variable.
 * - `GetMacro%a*%s*%(%s*["']([^"']+)["']` — `GetMacro*("Name")` → a Macro.
 */
const VARIABLE_BRACKET = /GSE\.V\[["']([\s\S]*?)["']\]/g;
const VARIABLE_CALL = /GSE\.V\.([A-Za-z0-9_]+)\s*\(/g;
const MACRO_CALL = /GetMacro[A-Za-z]*\s*\(\s*["']([^"']+)["']/g;

/** Collect every capture of a global pattern from `text` into `into`. */
function collectMatches(text: string, pattern: RegExp, into: Set<string>): void {
  pattern.lastIndex = 0;
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    const captured = match[1];
    if (captured !== undefined) into.add(captured);
  }
}

interface DependencyBuckets {
  Variables: Set<string>;
  Sequences: Set<string>;
  Macros: Set<string>;
}

/** Apply the three §4.1 text patterns to one string field. */
function scanText(text: string, buckets: DependencyBuckets): void {
  collectMatches(text, VARIABLE_BRACKET, buckets.Variables);
  collectMatches(text, VARIABLE_CALL, buckets.Variables);
  collectMatches(text, MACRO_CALL, buckets.Macros);
}

/**
 * Walk any model value: scan every string, register every Embed block's
 * `Sequence`, and recurse through arrays and objects — Loop children and both
 * If branches at any depth (conductor ruling, M1-07). An incomplete scan
 * under-populates `Dependencies`, which the encoder relies on.
 */
function scanValue(value: unknown, buckets: DependencyBuckets): void {
  if (typeof value === "string") {
    scanText(value, buckets);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) scanValue(item, buckets);
    return;
  }
  if (value === null || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  if (record.Type === "Embed" && typeof record.Sequence === "string") {
    buckets.Sequences.add(record.Sequence);
  }
  for (const key of Object.keys(record)) scanValue(record[key], buckets);
}

/**
 * The three GSE dependency-scanner patterns plus Embed collection
 * (`Utils.lua:982-1027`). Populate this or GSE loads every variable at login.
 *
 * Accepts a whole model object (Sequence, Collection, Variable or Macro) or a
 * bare `Actions` block array. Each bucket is sorted and deduplicated:
 * `Dependencies` are effectively sets — GSE will not load a variable twice.
 */
export function scanDependencies(model: GseObject | GseBlock[]): DependencyScan {
  const buckets: DependencyBuckets = {
    Variables: new Set(),
    Sequences: new Set(),
    Macros: new Set(),
  };
  scanValue(model, buckets);
  return {
    Variables: [...buckets.Variables].sort(),
    Sequences: [...buckets.Sequences].sort(),
    Macros: [...buckets.Macros].sort(),
  };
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
