/**
 * `codec/gse3.ts` — the `!GSE3!` envelope (`docs/GSE_FORMAT.md` §1, §3, §4, §9).
 *
 * Decode: `!GSE3!` + Base64 → raw DEFLATE → CBOR → wire value → plain model
 * (`codec/wire.ts`, §8 normalisation) → schema (`parseWithFindings`,
 * ADR-0011). Exactly six prefix characters are stripped; the pasted string is
 * capped at 1 MiB before anything else, ASCII-trimmed, and ASCII whitespace
 * inside the Base64 body is removed (players paste wrapped strings). `!GSE3!+`
 * is refused as protected content, an unknown `!GSE…!` prefix is a typed
 * error naming it, a string with no prefix goes to `codec/legacy/`, and
 * anything else starting with `!` is malformed — never guessed at.
 *
 * Encode: the model is cloned, checked for protected content (`!GSE3!+`
 * strings anywhere, Lua-truthy `noExport`), validated by its schema, given its
 * export-managed fields (`GSEVersion` 3300, `Dependencies` from the scanner,
 * `Checksum` dropped, `objectType` on a standalone Variable / Macro; on a
 * Collection also `ElementCount`, each member's `name` / `MetaData.Name` from
 * its key and `objectType` on a Macro member, §3), converted
 * to the wire shape with integer keys where GSE reads integers, CBOR-encoded,
 * raw-deflated and Base64-encoded behind `!GSE3!`. Never `!GSE3!+`, never a
 * `Checksum`, never a legacy string; output over 1 MiB is refused so every
 * emitted export decodes.
 */
import { ZodError, type ZodType } from "zod";

import { decodeBase64, encodeBase64 } from "./base64";
import { CborDecodeError, CborSizeError, decodeCbor, encodeCbor, type CborValue } from "./cbor";
import { deflateRaw, inflateRaw } from "./deflate";
import {
  MalformedExportError,
  ProtectedContentError,
  SizeLimitError,
  UnknownPrefixError,
} from "./errors";
import { decodeLegacy } from "./legacy/index";
import {
  collectionToWire,
  findProtectedString,
  hasOwn,
  isLuaTruthy,
  isPlainObject,
  modelToWire,
  normaliseCollection,
  normaliseSequence,
  normaliseVariable,
  type PlainObject,
  sequenceToWire,
  wireToModel,
} from "./wire";
import { scanDependencies, sequenceBlocks } from "../dependencies";
import type { DecodedGseObject, GseObject, GseObjectKind } from "../index";
import {
  cloneModel,
  CollectionSchema,
  MacroSchema,
  parseWithFindings,
  PROTO_KEY,
  type SchemaFinding,
  SequenceSchema,
  VariableSchema,
} from "../schema";

export {
  MalformedExportError,
  ProtectedContentError,
  SizeLimitError,
  UnknownPrefixError,
} from "./errors";

/** §9: the raw pasted string, prefix included, before Base64; and the emitted string. */
export const MAX_ENCODED_CHARS = 1_048_576;
/** §9: bytes out of DEFLATE, enforced while inflating; also the CBOR byte cap. */
export const MAX_INFLATED_BYTES = 4_194_304;
/**
 * §1.8: the lowest `MetaData.GSEVersion` a current client accepts (`> 3200`),
 * emitted always, even over a higher value in the model (decided 2026-09-13).
 */
export const EMITTED_GSE_VERSION = 3300;

const PREFIX = "!GSE3!";
/** §9 "Input and prefix": the only strings that are candidate `!GSE…!` prefixes. */
const PREFIX_GRAMMAR = /^!GSE[0-9A-Za-z]{1,3}!/;
/** §9: ASCII-only trim — space, \t, \n, \v, \f, \r. */
const EDGE_WHITESPACE = /^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g;
/** §9: what may appear inside a pasted Base64 body. */
const BODY_WHITESPACE = /[ \t\r\n]+/g;
/**
 * §1.6: a legacy export is made of the 6-bit alphabet `a-zA-Z0-9()` only, so
 * only a string that starts with one of those characters is routed to
 * `codec/legacy/`. Anything else that does not start with `!` — a leading
 * BOM, U+00A0, U+200B, punctuation — is malformed here (§9 "Input and prefix").
 */
const LEGACY_LEAD = /^[A-Za-z0-9()]/;

// ---------------------------------------------------------------------------
// Decode

/**
 * Decode a `!GSE3!` (or legacy, no-prefix) export string into the model.
 * See the module header for the rules and `docs/GSE_FORMAT.md` §9 for the
 * error each layer raises.
 */
export function decodeGse3(encoded: string): DecodedGseObject {
  if (typeof encoded !== "string") throw new TypeError("decode() expects a string");
  if (encoded.length > MAX_ENCODED_CHARS) {
    throw new SizeLimitError("encoded", MAX_ENCODED_CHARS);
  }
  const trimmed = encoded.replace(EDGE_WHITESPACE, "");
  if (trimmed === "") throw new MalformedExportError("Export string is empty");
  if (!trimmed.startsWith("!")) {
    if (LEGACY_LEAD.test(trimmed)) return fromLegacy(trimmed);
    throw new MalformedExportError(
      "Export starts with a character that is neither a !GSE…! prefix nor a legacy export",
    );
  }

  const match = PREFIX_GRAMMAR.exec(trimmed);
  if (match === null) {
    throw new MalformedExportError("Export starts with '!' but carries no !GSE…! prefix");
  }
  const prefix = match[0];
  if (prefix !== PREFIX) throw new UnknownPrefixError(prefix);

  const body = trimmed.slice(PREFIX.length).replace(BODY_WHITESPACE, "");
  if (body.startsWith("+")) {
    throw new ProtectedContentError(
      "!GSE3!+ is a protected (packed) export; it is never decoded, stored or re-exported",
    );
  }
  const compressed = decodeBase64(body);
  const cbor = inflateRaw(compressed, MAX_INFLATED_BYTES);
  let wire: CborValue;
  try {
    wire = decodeCbor(cbor, { maxBytes: MAX_INFLATED_BYTES });
  } catch (error) {
    if (error instanceof CborDecodeError) {
      throw new MalformedExportError(`CBOR layer is malformed: ${clip(error.message)}`, {
        cause: error,
      });
    }
    throw error;
  }
  return fromPlain(wireToModel(wire), []);
}

/**
 * A no-prefix string: the pre-3.2.28 pipeline (§1.6, `codec/legacy/`, M1-04),
 * decode only. A `legacy-gse3` record arrives as the plain-object sequence
 * table (`Macros` already renamed to `Versions`, `MetaData.Name` filled) and
 * goes through the same §8 normalisation and `SequenceSchema` parse as a
 * `!GSE3!` sequence, so a legacy import reaches the editor validated and its
 * findings (ADR-0011) travel with the codec's. A `legacy-gse2` record is not
 * a GSE3 model and is refused with the conversion hint.
 */
function fromLegacy(trimmed: string): DecodedGseObject {
  const result = decodeLegacy(trimmed);
  if (result.format === "legacy-gse2") {
    throw new MalformedExportError(
      clip(
        result.conversionHint ??
          "A GSE 2 export cannot be imported by current GSE; convert it with GSE 3.0–3.2 first",
      ),
    );
  }
  if (!isPlainObject(result.value)) {
    throw new MalformedExportError("Legacy GSE3 record did not convert to a sequence table");
  }
  const protectedAt = findProtectedString(result.value);
  if (protectedAt !== undefined) {
    throw new ProtectedContentError(
      `Protected (!GSE3!+) content at ${clip(protectedAt, 80)} is never decoded or stored`,
    );
  }
  return parseKind("sequence", SequenceSchema, normaliseSequence(result.value), [
    ...result.findings,
  ]);
}

/**
 * §1.3 dispatch on the decoded shape, then the §8 normalisation and the
 * schema. `findings` carries what an earlier layer already reported.
 */
function fromPlain(plain: unknown, findings: SchemaFinding[]): DecodedGseObject {
  const protectedAt = findProtectedString(plain);
  if (protectedAt !== undefined) {
    throw new ProtectedContentError(
      `Protected (!GSE3!+) content at ${clip(protectedAt, 80)} is never decoded or stored`,
    );
  }
  if (Array.isArray(plain)) {
    if (plain.length !== 2 || typeof plain[0] !== "string" || !isPlainObject(plain[1])) {
      throw new MalformedExportError("A sequence export must be the array [name, sequenceTable]");
    }
    return parseKind("sequence", SequenceSchema, normaliseSequence(plain[1]), findings);
  }
  if (!isPlainObject(plain)) {
    throw new MalformedExportError("The top-level CBOR item must be an array or a map");
  }
  if (hasOwn(plain, "type") && plain["type"] === "COLLECTION") {
    if (hasOwn(plain, PROTO_KEY)) {
      // §9 "Collection envelope": outside the decoded value, reported at $envelope.
      findings.push({
        ruleId: "W_PROTO_KEY_DROPPED",
        severity: "warning",
        path: `$envelope.${PROTO_KEY}`,
        message: `Dropped the own "${PROTO_KEY}" key at $envelope.${PROTO_KEY}: a GSE model never carries one (ADR-0011)`,
      });
    }
    const payload = hasOwn(plain, "payload") ? plain["payload"] : undefined;
    if (!isPlainObject(payload)) {
      throw new MalformedExportError("A COLLECTION envelope must carry a payload table");
    }
    return parseKind("collection", CollectionSchema, normaliseCollection(payload), findings);
  }
  if (hasOwn(plain, "objectType")) {
    const objectType = plain["objectType"];
    if (objectType === "VARIABLE") {
      return parseKind("variable", VariableSchema, normaliseVariable(plain), findings);
    }
    if (objectType === "MACRO") return parseKind("macro", MacroSchema, plain, findings);
    throw new MalformedExportError(
      `objectType ${describe(objectType)} is neither VARIABLE nor MACRO`,
    );
  }
  if (hasOwn(plain, "MetaData") && isPlainObject(plain["MetaData"])) {
    return parseKind("sequence", SequenceSchema, normaliseSequence(plain), findings);
  }
  if (hasOwn(plain, "Macros") && !hasOwn(plain, "Versions")) {
    throw new MalformedExportError(
      "A pre-3.2.28 record (Macros without Versions) cannot be imported; re-export it from gse.tools or a current GSE first",
    );
  }
  throw new MalformedExportError(
    "Unrecognised export shape: not a sequence, collection, variable or macro",
  );
}

function parseKind(
  kind: GseObjectKind,
  schema: ZodType,
  input: PlainObject,
  findings: SchemaFinding[],
): DecodedGseObject {
  try {
    const parsed = parseWithFindings(schema, input);
    return {
      kind,
      value: parsed.value as GseObject,
      findings: [...findings, ...parsed.findings],
    };
  } catch (error) {
    if (error instanceof ZodError) {
      throw new MalformedExportError(
        `The export does not match the GSE ${kind} model: ${firstIssue(error)}`,
        { cause: error },
      );
    }
    if (error instanceof RangeError) {
      // zod overflows the call stack collecting issues for a hostile export of
      // ~262k invalid blocks; inside the caps, but not a model. Typed refusal.
      throw new MalformedExportError(
        `The export is too large or too deeply nested to validate as a GSE ${kind}`,
        { cause: error },
      );
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Encode

const SCHEMAS: Record<GseObjectKind, ZodType> = {
  sequence: SequenceSchema,
  collection: CollectionSchema,
  variable: VariableSchema,
  macro: MacroSchema,
};

/**
 * Encode a model as a `!GSE3!` string. See the module header for what is
 * refused and which fields the encoder owns.
 */
export function encodeGse3(kind: GseObjectKind, value: GseObject): string {
  if (typeof kind !== "string" || !hasOwn(SCHEMAS, kind)) {
    throw new TypeError(`encode(): unknown kind ${describe(kind)}`);
  }
  if (!isPlainObject(value)) {
    throw new TypeError("encode(): the value must be a plain model object");
  }
  const protectedAt = findProtectedString(value);
  if (protectedAt !== undefined) {
    throw new ProtectedContentError(
      `Protected (!GSE3!+) content at ${clip(protectedAt, 80)} is never re-exported`,
    );
  }
  refuseNoExport(kind, value);

  let model: PlainObject;
  try {
    model = SCHEMAS[kind].parse(cloneModel(value)) as PlainObject;
  } catch (error) {
    if (error instanceof ZodError) {
      throw new TypeError(
        `encode(): the value does not match the ${kind} model: ${firstIssue(error)}`,
        {
          cause: error,
        },
      );
    }
    if (error instanceof RangeError) {
      throw new TypeError(`encode(): the value is too large or too deep to validate as a ${kind}`, {
        cause: error,
      });
    }
    throw error;
  }

  const wire = toWire(kind, prepare(kind, model));
  let cbor: Uint8Array;
  try {
    cbor = encodeCbor(wire, { maxBytes: MAX_INFLATED_BYTES });
  } catch (error) {
    if (error instanceof CborSizeError) {
      throw new SizeLimitError("inflated", MAX_INFLATED_BYTES, undefined);
    }
    throw error;
  }
  const text = `${PREFIX}${encodeBase64(deflateRaw(cbor))}`;
  if (text.length > MAX_ENCODED_CHARS) throw new SizeLimitError("encoded", MAX_ENCODED_CHARS);
  return text;
}

/** §9 "Encoder": Lua-truthy `noExport` anywhere it marks protected content. */
function refuseNoExport(kind: GseObjectKind, value: PlainObject): void {
  const check = (owner: unknown, where: string): void => {
    if (isPlainObject(owner) && hasOwn(owner, "noExport") && isLuaTruthy(owner["noExport"])) {
      throw new ProtectedContentError(
        `${where} is marked noExport (protected content) and is never re-exported`,
      );
    }
  };
  const checkSequence = (table: unknown, where: string): void => {
    if (isPlainObject(table) && hasOwn(table, "MetaData")) check(table["MetaData"], where);
  };
  switch (kind) {
    case "sequence":
      checkSequence(value, "the sequence");
      return;
    case "variable":
    case "macro":
      check(value, `the ${kind}`);
      return;
    case "collection":
      for (const group of ["Sequences", "Variables", "Macros"] as const) {
        if (!hasOwn(value, group) || !isPlainObject(value[group])) continue;
        const members = value[group] as PlainObject;
        for (const name of Object.keys(members)) {
          const where = `collection member ${group}.${clip(name, 40)}`;
          if (group === "Sequences") checkSequence(members[name], where);
          else check(members[name], where);
        }
      }
      return;
  }
}

/** Export-managed fields (ADR-0004): `GSEVersion`, `Dependencies`, `Checksum`, `objectType`. */
function prepare(kind: GseObjectKind, model: PlainObject): PlainObject {
  switch (kind) {
    case "sequence":
      return prepareSequence(model);
    case "variable":
      return { ...prepareVariable(model), objectType: "VARIABLE" };
    case "macro":
      return { ...model, objectType: "MACRO" };
    case "collection":
      return prepareCollection(model);
  }
}

function prepareSequence(table: PlainObject): PlainObject {
  const meta = isPlainObject(table["MetaData"]) ? table["MetaData"] : {};
  const { Checksum: _dropped, ...kept } = meta;
  return {
    ...table,
    MetaData: {
      ...kept,
      GSEVersion: EMITTED_GSE_VERSION,
      Dependencies: scanDependencies(sequenceBlocks(table)),
    },
  };
}

function prepareVariable(variable: PlainObject): PlainObject {
  const funct = typeof variable["funct"] === "string" ? variable["funct"] : "";
  return { ...variable, Dependencies: scanDependencies({ funct }) };
}

/**
 * §3 collection members, as `GSE_GUI/Export.lua` assembles them (`81c48f17`):
 *
 * - a Sequence member is the stored table; its `MetaData.Name` is the key, so
 *   a model that lacks one gets the key (the import fills it the same way,
 *   `Utils.lua:516-517`);
 * - a Variable member gets `name = key` (`Export.lua:418`, the key wins over
 *   a stale name) and nothing else: GSE's export sets no `objectType` on it,
 *   so the encoder never injects one — a member that decoded without it is
 *   re-emitted without it, one that carried it keeps it. `buildCollection`
 *   stamps `objectType = "VARIABLE"` when it assembles a new export (§4.1
 *   verify note, 2026-09-15);
 * - a Macro member gets `objectType = "MACRO"` and `name = key`
 *   (`Export.lua:577-579`).
 */
function prepareSequenceMember(table: PlainObject, name: string): PlainObject {
  const prepared = prepareSequence(table);
  const meta = prepared["MetaData"] as PlainObject;
  if (isLuaTruthy(meta["Name"])) return prepared;
  return { ...prepared, MetaData: { ...meta, Name: name } };
}

function prepareVariableMember(variable: PlainObject, name: string): PlainObject {
  return { ...prepareVariable(variable), name };
}

function prepareMacroMember(macro: PlainObject, name: string): PlainObject {
  return { ...macro, objectType: "MACRO", name };
}

/**
 * Each member by its group, then `ElementCount` — the encoder owns it the way
 * it owns `GSEVersion`: the number of members across the three groups
 * (`Export.lua:142` starts at 0 and counts one per member), replacing
 * whatever the model carried.
 */
function prepareCollection(payload: PlainObject): PlainObject {
  const groups: [string, (member: PlainObject, name: string) => PlainObject][] = [
    ["Sequences", prepareSequenceMember],
    ["Variables", prepareVariableMember],
    ["Macros", prepareMacroMember],
  ];
  let out = payload;
  let elementCount = 0;
  for (const [group, prepareMember] of groups) {
    if (!hasOwn(out, group) || !isPlainObject(out[group])) continue;
    const members = out[group] as PlainObject;
    const names = Object.keys(members);
    elementCount += names.length;
    const prepared = Object.fromEntries(
      names.map((name): [string, unknown] => {
        const member = members[name];
        return [name, isPlainObject(member) ? prepareMember(member, name) : member];
      }),
    );
    out = { ...out, [group]: prepared };
  }
  return { ...out, ElementCount: elementCount };
}

/** §1.3: the envelope per kind. */
function toWire(kind: GseObjectKind, model: PlainObject): CborValue {
  switch (kind) {
    case "sequence": {
      const meta = model["MetaData"];
      const name = isPlainObject(meta) && typeof meta["Name"] === "string" ? meta["Name"] : "";
      return [name, sequenceToWire(model)];
    }
    case "collection":
      return new Map<string, CborValue>([
        ["type", "COLLECTION"],
        ["payload", collectionToWire(model)],
      ]);
    case "variable":
    case "macro":
      return modelToWire(model, kind);
  }
}

// ---------------------------------------------------------------------------
// Messages: bounded, never echoing input at length

function clip(text: string, max = 120): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function describe(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(clip(value, 24));
  if (value === null) return "null";
  if (typeof value === "object") return Array.isArray(value) ? "an array" : "a table";
  return clip(String(value), 24);
}

function firstIssue(error: ZodError): string {
  const issue = error.issues[0];
  if (issue === undefined) return "invalid";
  const path = issue.path.map(String).join(".");
  return clip(path === "" ? issue.message : `${path}: ${issue.message}`, 120);
}
