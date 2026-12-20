/**
 * Pre-3.2.28 GSE3 sequence (an AceSerializer `Map`) → the plain-object GSE
 * model, the shape `decode()` returns for a `!GSE3!` string.
 *
 * What GSE 3.2.27 exported (`GSE_Utils/Utils.lua:32`, `:279-345` at `3.2.27`)
 * is `{ MetaData = {…}, Macros = { [1] = {Actions = {…}, …}, … } }`. Current
 * GSE calls that the "pre-#1853 schema": `Macros` became `Versions`, the
 * in-game auto-rename was later retired, and a `Macros`-only record is now
 * refused with "Upload it to https://gse.tools to update it"
 * (`GSE_Utils/Utils.lua` `checkSeqStructure`, `GSE.OOCPerformMergeAction`,
 * `GSE.processWAGOImport`; `GSE/API/Storage.lua` `migrateSequenceVersions`,
 * "macros-deprecated"; master, read 2026-09-14). This module performs that
 * rename, so an old forum macro imports here even though current GSE refuses
 * it. A record that already carries `Versions` is taken as it is.
 *
 * Shape rules (`docs/GSE_FORMAT.md` §2, §9 "Legacy decode rules"):
 * - `Versions` (or `Macros`) keys must be non-negative integers and become the
 *   canonical-decimal record keys of the model (`src/schema/integer-keys.ts`).
 *   Sparse maps are legal (§2); a string, boolean, negative or fractional key
 *   is refused, `__proto__` included, with no warning.
 * - A version's `Actions`, and an `If` block's `[1]` and `[2]`, are arrays:
 *   their keys must be exactly 1..n; a gap, a string key, `0` or a fraction is
 *   refused. A `Loop` block keeps its integer children as record keys beside
 *   its string config.
 * - Every other table is converted by shape: keys exactly 1..n (n ≥ 1) make an
 *   array, as the game's CBOR encoder would emit it; anything else makes an
 *   ordinary object whose integer keys are spelled in canonical decimal. A
 *   numeric key and a string key naming the same field, a boolean key, or a
 *   non-integer numeric key is refused.
 * - Conversion never drops a table entry silently. The one deliberate drop is
 *   ADR-0011: an own `__proto__` key is dropped and reported as
 *   `W_PROTO_KEY_DROPPED` at its dotted path; `constructor` and `prototype`
 *   are kept as own data.
 * - Every object is built with `Object.fromEntries` (own data properties, no
 *   setter, prototype `Object.prototype`) and shares nothing with the input.
 * - `MetaData.Name` is authoritative when present (`Utils.lua:671` at master);
 *   when absent it is filled from the record name, so the model is complete.
 */
import { dottedPath, type ModelPath } from "../../schema/model";
import { PROTO_KEY } from "../../schema/proto-key";
import type { SchemaFinding } from "../../schema/findings";
import type { AceTable, AceValue } from "./aceserializer";
import { excerpt, LegacyDecodeError } from "./errors";

/** A legacy GSE3 sequence as the plain-object GSE model (ordinary objects, arrays). */
export type LegacyGseModel = Record<string, unknown>;

export interface LegacyConversion {
  value: LegacyGseModel;
  findings: SchemaFinding[];
}

type Entry = [string, unknown];

class Converter {
  readonly findings: SchemaFinding[] = [];

  /** The sequence table → model. `name` fills `MetaData.Name` when absent. */
  sequence(table: AceTable, name: string): LegacyGseModel {
    const hasVersions = table.has("Versions");
    const entries = this.entries(table, [], (key, value, path) => {
      if (key === "MetaData") {
        return [key, this.metaData(value, path, name)];
      }
      if (key === "Versions" || (key === "Macros" && !hasVersions)) {
        return ["Versions", this.versions(value, ["Versions"])];
      }
      return [key, this.unknown(value, path)];
    });
    return Object.fromEntries(entries);
  }

  private metaData(value: AceValue, path: ModelPath, name: string): unknown {
    if (!(value instanceof Map)) {
      throw new LegacyDecodeError("Legacy GSE3 record: MetaData is not a table");
    }
    const entries = this.entries(value, path, (key, child, childPath) => [
      key,
      this.unknown(child, childPath),
    ]);
    if (!entries.some(([key]) => key === "Name")) entries.push(["Name", name]);
    return Object.fromEntries(entries);
  }

  private versions(value: AceValue, path: ModelPath): unknown {
    if (!(value instanceof Map)) {
      throw new LegacyDecodeError("Legacy GSE3 record: the versions table is not a table");
    }
    const entries: Entry[] = [];
    for (const [key, child] of value) {
      if (typeof key !== "number" || !Number.isSafeInteger(key) || key < 0) {
        throw new LegacyDecodeError(
          `Legacy GSE3 record: Versions key ${describe(key)} is not a non-negative integer`,
        );
      }
      const spelled = String(key);
      entries.push([spelled, this.version(child, [...path, spelled])]);
    }
    return Object.fromEntries(entries);
  }

  private version(value: AceValue, path: ModelPath): unknown {
    if (!(value instanceof Map)) return value;
    return Object.fromEntries(
      this.entries(value, path, (key, child, childPath) =>
        key === "Actions"
          ? [key, this.blockArray(child, childPath)]
          : [key, this.unknown(child, childPath)],
      ),
    );
  }

  /** `Actions`, or an If branch: keys exactly 1..n, each a block. */
  private blockArray(value: AceValue, path: ModelPath): unknown {
    if (!(value instanceof Map)) return value;
    if (value.size === 0) return [];
    const items = listItems(value);
    if (items === undefined) {
      throw new LegacyDecodeError(
        `Legacy GSE3 record: ${excerpt(dottedPath(path), 60)} is not a gapless 1..n list`,
      );
    }
    return items.map((item, index) => this.block(item, [...path, index]));
  }

  private block(value: AceValue, path: ModelPath): unknown {
    if (!(value instanceof Map)) return value;
    const type = value.get("Type");
    return Object.fromEntries(
      this.entries(value, path, (key, child, childPath, rawKey) => {
        if (type === "If" && (rawKey === 1 || rawKey === 2)) {
          return [key, this.blockArray(child, childPath)];
        }
        if (type === "Loop" && typeof rawKey === "number") {
          return [key, this.block(child, childPath)];
        }
        return [key, this.unknown(child, childPath)];
      }),
    );
  }

  /** Anything not modelled: a list becomes an array, any other table an object. */
  private unknown(value: AceValue, path: ModelPath): unknown {
    if (!(value instanceof Map)) return value;
    const items = listItems(value);
    if (items !== undefined) {
      return items.map((item, index) => this.unknown(item, [...path, index]));
    }
    return Object.fromEntries(
      this.entries(value, path, (key, child, childPath) => [key, this.unknown(child, childPath)]),
    );
  }

  /**
   * The object entries of `table`: keys spelled as model keys, `__proto__`
   * dropped and reported, every other entry mapped by `convert`.
   */
  private entries(
    table: AceTable,
    path: ModelPath,
    convert: (key: string, value: AceValue, path: ModelPath, rawKey: AceValue) => Entry,
  ): Entry[] {
    const entries: Entry[] = [];
    const seen = new Set<string>();
    for (const [rawKey, value] of table) {
      const key = modelKey(rawKey, path);
      if (seen.has(key)) {
        throw new LegacyDecodeError(
          `Legacy GSE3 record: ${excerpt(dottedPath([...path, key]), 60)} is named by both a number and a string key`,
        );
      }
      seen.add(key);
      if (key === PROTO_KEY) {
        const dotted = dottedPath([...path, key]);
        this.findings.push({
          ruleId: "W_PROTO_KEY_DROPPED",
          severity: "warning",
          path: dotted,
          message: `Dropped the own "${PROTO_KEY}" key at ${dotted}: a GSE model never carries one (ADR-0011)`,
        });
        continue;
      }
      entries.push(convert(key, value, [...path, key], rawKey));
    }
    return entries;
  }
}

/** A table's values in order when its keys are exactly 1..n (n ≥ 1); else `undefined`. */
function listItems(table: AceTable): AceValue[] | undefined {
  const size = table.size;
  if (size === 0) return undefined;
  const items: AceValue[] = new Array<AceValue>(size);
  for (const [key, value] of table) {
    if (typeof key !== "number" || !Number.isInteger(key) || key < 1 || key > size) {
      return undefined;
    }
    items[key - 1] = value;
  }
  return items;
}

/** The model spelling of a Lua table key inside an object. */
function modelKey(key: AceValue, path: ModelPath): string {
  if (typeof key === "string") return key;
  if (typeof key === "number" && Number.isSafeInteger(key)) return String(key);
  throw new LegacyDecodeError(
    `Legacy GSE3 record: ${excerpt(dottedPath(path) || "(root)", 60)} has a ${describe(key)} key, which the model cannot carry`,
  );
}

function describe(key: AceValue): string {
  if (typeof key === "string") return excerpt(JSON.stringify(key));
  if (key instanceof Map) return "table";
  return `${typeof key} ${String(key)}`;
}

/**
 * Guard: every node of a converted model is a primitive, an array or an
 * ordinary object. The schema's `isPlainObject` passes anything else through
 * by reference (M1-01 review), so a `Map` or class instance leaking from here
 * would reach the model unparsed. Cannot trigger by construction; it is a
 * programming error, hence `TypeError`.
 */
function assertPlainModel(node: unknown, path: ModelPath): void {
  if (node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((item: unknown, index) => assertPlainModel(item, [...path, index]));
    return;
  }
  if (Object.getPrototypeOf(node) !== Object.prototype) {
    throw new TypeError(`Legacy conversion produced a non-plain object at ${dottedPath(path)}`);
  }
  for (const [key, child] of Object.entries(node)) {
    assertPlainModel(child, [...path, key]);
  }
}

/**
 * Convert a legacy GSE3 sequence table to the model.
 *
 * @throws LegacyDecodeError for a shape the model cannot carry losslessly.
 */
export function convertLegacySequence(table: AceTable, name: string): LegacyConversion {
  const converter = new Converter();
  const value = converter.sequence(table, name);
  assertPlainModel(value, []);
  return { value, findings: converter.findings };
}
