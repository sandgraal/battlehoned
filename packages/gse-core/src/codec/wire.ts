/**
 * `codec/wire.ts` — between the CBOR wire value (`codec/cbor.ts`: `Map`s,
 * arrays, primitives) and the plain-object model the schemas parse
 * (`docs/GSE_FORMAT.md` §2–§4, §8).
 *
 * Decode direction (`wireToModel` + `normalise…`): every CBOR map becomes an
 * ordinary object built with `Object.fromEntries`, so an own `__proto__` key is
 * data — never a prototype — until `parseWithFindings` drops and reports it
 * (ADR-0011). Integer keys become their canonical decimal spelling
 * (`schema/integer-keys.ts`); an integer key and a string key that spell the
 * same field are refused. Then the §8 normalisation, at the positions the
 * model documents and nowhere else: `Versions` given as a CBOR array (a
 * gapless Lua table) becomes the integer-keyed record, and a gapless
 * integer-keyed map (including an empty one) at an array position — `Actions`,
 * an If branch, a `Dependencies` bucket, `eventNames` — becomes the array. The
 * schema itself stays strict.
 *
 * Encode direction (`modelToWire`): plain objects become `Map`s with string
 * keys, except at the documented integer-keyed positions — `Versions`, and the
 * canonical-integer keys of a block (Loop children, If branches) — which become
 * CBOR unsigned-integer keys. Arrays stay arrays. Anything that is not plain
 * data (a `Map`, a class instance, `undefined` in an array) is refused: the
 * model handed to the codec is plain objects, never `Map`s.
 */
import type { CborKey, CborValue } from "./cbor";
import { MalformedExportError } from "./errors";
import { INTEGER_KEY_PATTERN } from "../schema/integer-keys";
import { PROTO_KEY } from "../schema/proto-key";

export type PlainObject = Record<string, unknown>;

/** Own enumerable property check that never walks the prototype chain. */
export function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

/** Plain data objects: literals, decoder output. Not `Map`s, arrays or class instances. */
export function isPlainObject(value: unknown): value is PlainObject {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** A key that is the canonical spelling of a CBOR unsigned integer. */
function isIntegerKey(key: string): boolean {
  return INTEGER_KEY_PATTERN.test(key) && Number.isSafeInteger(Number(key));
}

/** A short, safe rendering of a key for an error message. */
function describeKey(key: unknown): string {
  const text = typeof key === "string" ? key : String(key);
  const clipped = text.length > 24 ? `${text.slice(0, 24)}…` : text;
  return JSON.stringify(clipped);
}

// ---------------------------------------------------------------------------
// Wire → model

/**
 * CBOR wire value → plain model value. Maps become ordinary objects; integer
 * keys become their decimal spelling. Refuses a map whose integer and string
 * keys collide after spelling (`1` and `"1"`), which no Lua table can carry
 * unambiguously into the model.
 */
export function wireToModel(value: CborValue | Map<unknown, unknown>): unknown {
  if (Array.isArray(value)) return value.map(wireToModel);
  if (value instanceof Map) {
    const entries: [string, unknown][] = [];
    const seen = new Set<string>();
    for (const [key, entry] of value) {
      let name: string;
      if (typeof key === "string") name = key;
      else if (typeof key === "number" && Number.isSafeInteger(key)) name = String(key);
      else
        throw new MalformedExportError(`Map key ${describeKey(key)} is not an integer or a string`);
      if (seen.has(name)) {
        throw new MalformedExportError(
          `Map keys ${describeKey(name)} (integer) and ${describeKey(name)} (string) name the same field`,
        );
      }
      seen.add(name);
      entries.push([name, wireToModel(entry as CborValue)]);
    }
    return Object.fromEntries(entries);
  }
  return value;
}

/** `true` when `value` is an object whose keys are exactly `"1"…"n"` (n ≥ 0). */
function isGaplessIntegerObject(value: PlainObject): boolean {
  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i += 1) {
    if (keys[i] !== String(i + 1)) return false;
  }
  return true;
}

/** §8: at an array position, a gapless integer-keyed map (or an empty map) is the array. */
function atArrayPosition(value: unknown): unknown {
  if (isPlainObject(value) && !hasOwn(value, PROTO_KEY) && isGaplessIntegerObject(value)) {
    return Object.keys(value).map((key) => value[key]);
  }
  return value;
}

/** §8: at an integer-keyed record position, a CBOR array is the record keyed `1…n`. */
function atRecordPosition(value: unknown): unknown {
  if (Array.isArray(value)) {
    return Object.fromEntries(
      value.map((item, index): [string, unknown] => [String(index + 1), item]),
    );
  }
  return value;
}

/** Rebuild `object` with `key` replaced by `value`, keeping key order and never assigning by bracket. */
function withKey(object: PlainObject, key: string, value: unknown): PlainObject {
  return Object.fromEntries(
    Object.keys(object).map((name): [string, unknown] => [
      name,
      name === key ? value : object[name],
    ]),
  );
}

function normaliseBlock(block: unknown): unknown {
  if (!isPlainObject(block)) return block;
  let out = block;
  const type = hasOwn(block, "Type") ? block["Type"] : undefined;
  if (type === "If") {
    for (const branch of ["1", "2"]) {
      if (!hasOwn(out, branch)) continue;
      const items = atArrayPosition(out[branch]);
      out = withKey(out, branch, Array.isArray(items) ? items.map(normaliseBlock) : items);
    }
  } else if (type === "Loop") {
    for (const key of Object.keys(out)) {
      if (isIntegerKey(key)) out = withKey(out, key, normaliseBlock(out[key]));
    }
  }
  return out;
}

function normaliseActions(actions: unknown): unknown {
  const items = atArrayPosition(actions);
  return Array.isArray(items) ? items.map(normaliseBlock) : items;
}

function normaliseVersion(version: unknown): unknown {
  if (!isPlainObject(version) || !hasOwn(version, "Actions")) return version;
  return withKey(version, "Actions", normaliseActions(version["Actions"]));
}

const DEPENDENCY_BUCKETS = ["Variables", "Sequences", "Macros"] as const;

function normaliseDependencies(dependencies: unknown): unknown {
  if (!isPlainObject(dependencies)) return dependencies;
  let out = dependencies;
  for (const bucket of DEPENDENCY_BUCKETS) {
    if (hasOwn(out, bucket)) out = withKey(out, bucket, atArrayPosition(out[bucket]));
  }
  return out;
}

/**
 * The §8 normalisation of a decoded sequence table, before the schema sees it.
 *
 * @throws MalformedExportError for a `Versions` key that is not a canonical
 *   unsigned integer, `__proto__` included (§9 "Prefix case").
 */
export function normaliseSequence(table: PlainObject): PlainObject {
  let out = table;
  if (hasOwn(out, "Versions")) {
    const versions = atRecordPosition(out["Versions"]);
    if (isPlainObject(versions)) {
      for (const key of Object.keys(versions)) {
        if (!isIntegerKey(key)) {
          throw new MalformedExportError(
            `Versions key ${describeKey(key)} is not an unsigned integer; GSE reads Versions[n] only`,
          );
        }
      }
      out = withKey(
        out,
        "Versions",
        Object.fromEntries(
          Object.keys(versions).map((key): [string, unknown] => [
            key,
            normaliseVersion(versions[key]),
          ]),
        ),
      );
    } else {
      out = withKey(out, "Versions", versions);
    }
  }
  if (hasOwn(out, "MetaData")) {
    const meta = out["MetaData"];
    if (isPlainObject(meta) && hasOwn(meta, "Dependencies")) {
      out = withKey(
        out,
        "MetaData",
        withKey(meta, "Dependencies", normaliseDependencies(meta["Dependencies"])),
      );
    }
  }
  return out;
}

/** The §8 normalisation of a decoded Variable object (§4.1). */
export function normaliseVariable(variable: PlainObject): PlainObject {
  let out = variable;
  if (hasOwn(out, "Dependencies")) {
    out = withKey(out, "Dependencies", normaliseDependencies(out["Dependencies"]));
  }
  if (hasOwn(out, "eventNames"))
    out = withKey(out, "eventNames", atArrayPosition(out["eventNames"]));
  return out;
}

/**
 * §3, `Utils.lua:497-521`: on import the collection key becomes a Variable or
 * Macro member's `name` only when the member does not already carry one
 * (`if not v.name then v.name = name end`).
 */
function nameMember(member: PlainObject, name: string): PlainObject {
  return isLuaTruthy(member["name"]) ? member : { ...member, name };
}

/**
 * `Utils.lua:515-518`: `v.MetaData = v.MetaData or {}`, then the key becomes
 * `MetaData.Name` when there is none — including for a table with no
 * `MetaData` at all. A `MetaData` that is not a table is left for the schema
 * to refuse.
 */
function nameSequenceMember(table: PlainObject, name: string): PlainObject {
  const meta = hasOwn(table, "MetaData") ? table["MetaData"] : undefined;
  if (meta === undefined || meta === null) return { ...table, MetaData: { Name: name } };
  if (!isPlainObject(meta) || isLuaTruthy(meta["Name"])) return table;
  return withKey(table, "MetaData", { ...meta, Name: name });
}

/**
 * The §8 normalisation of a decoded Collection payload (§3): each member by
 * its kind, then its name from the key when it carries none.
 */
export function normaliseCollection(payload: PlainObject): PlainObject {
  let out = payload;
  const groups: [string, (member: PlainObject, name: string) => PlainObject][] = [
    ["Sequences", (member, name) => nameSequenceMember(normaliseSequence(member), name)],
    ["Variables", (member, name) => nameMember(normaliseVariable(member), name)],
    ["Macros", nameMember],
  ];
  for (const [group, normalise] of groups) {
    if (!hasOwn(out, group) || !isPlainObject(out[group])) continue;
    const members = out[group] as PlainObject;
    out = withKey(
      out,
      group,
      Object.fromEntries(
        Object.keys(members).map((name): [string, unknown] => {
          const member = members[name];
          return [name, isPlainObject(member) ? normalise(member, name) : member];
        }),
      ),
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// Model → wire

/** Generic conversion: string keys stay strings, arrays stay arrays. */
export function modelToWire(value: unknown, where = "value"): CborValue {
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string"
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown, index) => modelToWire(item, `${where}[${index}]`));
  }
  if (isPlainObject(value)) {
    const out = new Map<CborKey, CborValue>();
    for (const key of Object.keys(value)) {
      const entry = value[key];
      if (entry === undefined) continue; // JSON semantics: no value
      out.set(key, modelToWire(entry, `${where}.${key}`));
    }
    return out;
  }
  throw new TypeError(`encode(): ${where} is not plain model data (${describeValue(value)})`);
}

function describeValue(value: unknown): string {
  if (value === undefined) return "undefined";
  if (typeof value !== "object" || value === null) return typeof value;
  if (value instanceof Map) return "Map";
  const name = (value as { constructor?: { name?: unknown } }).constructor?.name;
  return typeof name === "string" && name !== "" ? name : "object";
}

/** A block: canonical-integer keys (Loop children, If branches) become CBOR unsigned-integer keys. */
function blockToWire(block: unknown, where: string): CborValue {
  if (!isPlainObject(block)) return modelToWire(block, where);
  const out = new Map<CborKey, CborValue>();
  const type = hasOwn(block, "Type") ? block["Type"] : undefined;
  for (const key of Object.keys(block)) {
    const entry = block[key];
    if (entry === undefined) continue;
    const path = `${where}.${key}`;
    if (!isIntegerKey(key)) {
      out.set(key, modelToWire(entry, path));
      continue;
    }
    if (type === "Loop") out.set(Number(key), blockToWire(entry, path));
    else if (type === "If" && Array.isArray(entry)) out.set(Number(key), blocksToWire(entry, path));
    else out.set(Number(key), modelToWire(entry, path));
  }
  return out;
}

function blocksToWire(blocks: unknown[], where: string): CborValue {
  return blocks.map((block: unknown, index) => blockToWire(block, `${where}[${index}]`));
}

function versionToWire(version: unknown, where: string): CborValue {
  if (!isPlainObject(version)) return modelToWire(version, where);
  const out = new Map<CborKey, CborValue>();
  for (const key of Object.keys(version)) {
    const entry = version[key];
    if (entry === undefined) continue;
    const path = `${where}.${key}`;
    out.set(
      key,
      key === "Actions" && Array.isArray(entry)
        ? blocksToWire(entry, path)
        : modelToWire(entry, path),
    );
  }
  return out;
}

/**
 * A sequence table → the CBOR map GSE reads: `Versions` keyed by unsigned
 * integers, `Actions` arrays of block maps whose integer keys are integers.
 */
export function sequenceToWire(table: PlainObject, where = "sequence"): Map<CborKey, CborValue> {
  const out = new Map<CborKey, CborValue>();
  for (const key of Object.keys(table)) {
    const entry = table[key];
    if (entry === undefined) continue;
    const path = `${where}.${key}`;
    if (key === "Versions" && isPlainObject(entry)) {
      const versions = new Map<CborKey, CborValue>();
      for (const versionKey of Object.keys(entry)) {
        if (!isIntegerKey(versionKey)) {
          throw new TypeError(
            `encode(): ${path} key ${describeKey(versionKey)} is not an unsigned integer`,
          );
        }
        const version = entry[versionKey];
        if (version === undefined) continue;
        versions.set(Number(versionKey), versionToWire(version, `${path}.${versionKey}`));
      }
      out.set(key, versions);
      continue;
    }
    out.set(key, modelToWire(entry, path));
  }
  return out;
}

/** A Collection payload → its CBOR map, sequence members through {@link sequenceToWire}. */
export function collectionToWire(payload: PlainObject): Map<CborKey, CborValue> {
  const out = new Map<CborKey, CborValue>();
  for (const key of Object.keys(payload)) {
    const entry = payload[key];
    if (entry === undefined) continue;
    if (key === "Sequences" && isPlainObject(entry)) {
      const members = new Map<CborKey, CborValue>();
      for (const name of Object.keys(entry)) {
        const member = entry[name];
        if (member === undefined) continue;
        members.set(
          name,
          isPlainObject(member)
            ? sequenceToWire(member, `Sequences.${name}`)
            : modelToWire(member, `Sequences.${name}`),
        );
      }
      out.set(key, members);
      continue;
    }
    out.set(key, modelToWire(entry, key));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Protected content

const PROTECTED_PREFIX = "!GSE3!";

function isTrimWhitespace(code: number): boolean {
  // space, \t, \n, \v, \f, \r — ASCII only (§9 "Input and prefix").
  return code === 0x20 || (code >= 0x09 && code <= 0x0d);
}

function isBodyWhitespace(code: number): boolean {
  // space, \t, \r, \n: what a pasted body may carry between characters.
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

/**
 * `true` for a string that, after the §9 normalisation, is a `!GSE3!+`
 * protected envelope (§1.5): leading ASCII whitespace trimmed, whitespace
 * between the prefix and the `+` removed.
 */
export function isProtectedExportString(text: string): boolean {
  let i = 0;
  while (i < text.length && isTrimWhitespace(text.charCodeAt(i))) i += 1;
  if (!text.startsWith(PROTECTED_PREFIX, i)) return false;
  i += PROTECTED_PREFIX.length;
  while (i < text.length && isBodyWhitespace(text.charCodeAt(i))) i += 1;
  return text.charCodeAt(i) === 0x2b; // "+"
}

/** The model path of the first protected string anywhere in `value`, or `undefined`. */
export function findProtectedString(value: unknown, path = ""): string | undefined {
  if (typeof value === "string") return isProtectedExportString(value) ? path : undefined;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findProtectedString(value[i], path === "" ? String(i) : `${path}.${i}`);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }
  if (isPlainObject(value)) {
    for (const key of Object.keys(value)) {
      const hit = findProtectedString(value[key], path === "" ? key : `${path}.${key}`);
      if (hit !== undefined) return hit;
    }
  }
  return undefined;
}

/** Lua truthiness: anything but `nil` and `false`. */
export function isLuaTruthy(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false;
}
