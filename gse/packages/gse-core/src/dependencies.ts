/**
 * `dependencies.ts` — `MetaData.Dependencies`, populated on export (M1-07;
 * moved here from `src/index.ts` by M1-03 so the `!GSE3!` encoder can import
 * it without a module cycle).
 */
import type { GseObject } from "./index";
import type { GseBlock } from "./schema";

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Every block of every version of a sequence table — what the encoder scans
 * for `MetaData.Dependencies` and what `buildCollection` walks for transitive
 * variable inclusion (`Utils.lua:982-1027` walks the whole stored table; the
 * blocks are where the references live). A table with no `Versions`, or a
 * version with no `Actions` array, contributes nothing.
 */
export function sequenceBlocks(table: unknown): GseBlock[] {
  if (!isRecord(table) || !isRecord(table["Versions"])) return [];
  const versions = table["Versions"];
  const blocks: GseBlock[] = [];
  for (const key of Object.keys(versions)) {
    const version = versions[key];
    if (isRecord(version) && Array.isArray(version["Actions"])) {
      for (const block of version["Actions"] as GseBlock[]) blocks.push(block);
    }
  }
  return blocks;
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
