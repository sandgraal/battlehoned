/**
 * Shared inputs for the `!GSE3!` codec graders (M1-03T): the fixture index, the
 * §1.4 synthetic fixture in each of its layers, synthetic-input builders and
 * the error predicates the graders share.
 *
 * Only `exampleSequence()` calls the codec (it decodes the fixture), so it
 * fails until M1-03. Everything else is Node zlib, Node Base64 and the
 * reference CBOR reader/writer in `cbor-walk.ts`.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

import { expect } from "vitest";

import { LegacyDecodeError } from "../../src/codec/legacy/index";
import {
  decode,
  MalformedExportError,
  NotImplementedError,
  ProtectedContentError,
  SizeLimitError,
  UnknownPrefixError,
  type Sequence,
} from "../../src/index";
import {
  asArray,
  asMap,
  type CborNode,
  cborOfExport,
  cborString,
  gse3StringOf,
  keyText,
  mapGet,
  setMapValue,
  walkCbor,
  writeCbor,
} from "./cbor-walk";

export const MiB = 1_048_576;
/** `docs/GSE_FORMAT.md` §9: the raw pasted string, prefix included, before Base64. */
export const MAX_ENCODED_CHARS = 1_048_576;
/** `docs/GSE_FORMAT.md` §9: bytes out of DEFLATE, enforced while inflating. */
export const MAX_INFLATED_BYTES = 4_194_304;

export const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "fixtures");
/** The §1.4 verified example: synthetic; its bytes carry SpecID 62 and GSEVersion 3307. */
export const EXAMPLE_FILE = "sequence_62_3307_12.1.0_synthetic.gse3";

export interface FixtureRow {
  file: string;
  kind: string;
  spec: string;
  gse_version: string;
  wow_version: string;
  captured_by: string;
  consent: string;
  edge_cases: string;
}

export function readFixtureIndex(): FixtureRow[] {
  const readme = readFileSync(join(FIXTURE_DIR, "README.md"), "utf8");
  const section = readme.split("## Index")[1]?.split("\n## ")[0] ?? "";
  const lines = section.split("\n").filter((line) => line.trim().startsWith("|"));
  const cells = (line: string): string[] =>
    line
      .trim()
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim().replace(/^`|`$/g, ""));
  const [header, ...body] = lines;
  if (!header) throw new Error("fixtures/README.md has no index table");
  const columns = cells(header);
  return body
    .filter((line) => !/^\|\s*-/.test(line.trim()))
    .map((line) => {
      const values = cells(line);
      return Object.fromEntries(
        columns.map((column, i) => [column, values[i] ?? ""]),
      ) as unknown as FixtureRow;
    });
}

/** One string per file; at most the one trailing newline a capture carried. */
export function readFixture(file: string): string {
  return readFileSync(join(FIXTURE_DIR, file), "utf8").replace(/\r?\n$/, "");
}

export const example = (): string => readFixture(EXAMPLE_FILE);
export const exampleBody = (): string => example().slice("!GSE3!".length);
/** The fixture's raw DEFLATE stream. */
export const exampleCompressed = (): Buffer => Buffer.from(exampleBody(), "base64");
/** The fixture's CBOR bytes, inflated by Node (not the codec). */
export const exampleCbor = (): Buffer => inflateRawSync(exampleCompressed());
/** The fixture's CBOR as a mutable node tree (reference reader, not the codec). */
export const exampleTree = (): CborNode => walkCbor(exampleCbor());

/** The sequence table node: element 2 of the `[name, table]` envelope (§1.3). */
export function exampleTable(tree: CborNode): CborNode {
  const table = asArray(tree, "top level")[1];
  asMap(table, "sequence table");
  return table as CborNode;
}

/** A fresh, mutable copy of the decoded §1.4 example. */
export function exampleSequence(): Sequence {
  const decoded = decode(example());
  expect(decoded.kind).toBe("sequence");
  return structuredClone(decoded.value) as Sequence;
}

export function thrown(call: () => unknown): unknown {
  try {
    call();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw, but it returned");
}

/** Every key of a CBOR map, asserting each is an unsigned integer (major 0). */
export function integerKeysOf(map: CborNode, where: string): number[] {
  return asMap(map, where).map(([key]) => {
    if (key.major !== 0) {
      throw new Error(`${where}: key ${keyText(key) ?? "?"} is CBOR major ${key.major}, not 0`);
    }
    return key.value;
  });
}

/** §1.3: a single sequence is the two-element array `[name, sequenceTable]`. */
export function sequenceTableOf(encoded: string): CborNode {
  const top = asArray(cborOfExport(encoded), "top level");
  expect(top).toHaveLength(2);
  expect(keyText(top[0])).toBeTypeOf("string");
  const table = top[1];
  asMap(table, "sequence table");
  return table as CborNode;
}

/** `!GSE3!` + standard Base64 of `bytes` taken as the DEFLATE layer (valid or deliberately not). */
export function exportOfBytes(bytes: Uint8Array): string {
  return `!GSE3!${Buffer.from(bytes).toString("base64")}`;
}

/** `!GSE3!` + standard Base64 of Node's raw DEFLATE (level 6) of `cbor`. */
export function exportOfCbor(cbor: Uint8Array | readonly number[]): string {
  return gse3StringOf(Uint8Array.from(cbor));
}

/** Wraps an existing node so `cborOf` embeds it unchanged. */
export class RawCbor {
  constructor(readonly node: CborNode) {}
}

/**
 * JS value → CBOR node, for synthetic inputs. Strings become byte strings
 * (major 2, the form GSE emits); safe integers majors 0/1; other numbers
 * float64; arrays arrays. `Map` keys are kept as given (numbers become
 * unsigned-integer keys, and a `"__proto__"` key is an ordinary entry);
 * plain-object keys become byte strings. `RawCbor` embeds a node as-is.
 */
export function cborOf(value: unknown): CborNode {
  if (value instanceof RawCbor) return value.node;
  if (typeof value === "string") return cborString(value);
  if (typeof value === "number") {
    if (Number.isSafeInteger(value)) {
      return value >= 0 ? { major: 0, value } : { major: 1, value };
    }
    return { major: 7, value };
  }
  if (typeof value === "boolean" || value === null) return { major: 7, value };
  if (Array.isArray(value)) return { major: 4, items: value.map(cborOf) };
  if (value instanceof Map) {
    return {
      major: 5,
      entries: [...value.entries()].map(([k, v]): [CborNode, CborNode] => [cborOf(k), cborOf(v)]),
    };
  }
  if (typeof value === "object") {
    return {
      major: 5,
      entries: Object.entries(value as object).map(([k, v]): [CborNode, CborNode] => [
        cborString(k),
        cborOf(v),
      ]),
    };
  }
  throw new TypeError(`cborOf: unsupported ${typeof value}`);
}

/** Synthetic, hand-built: the §1.4 fixture's CBOR with MetaData.Help = "a" × `length`. */
export function exampleCborWithHelp(length: number): Uint8Array {
  const tree = exampleTree();
  setMapValue(mapGet(exampleTable(tree), "MetaData"), "Help", cborString("a".repeat(length)));
  return writeCbor(tree);
}

/** The Help length whose synthetic CBOR is exactly `bytes` long. */
export function helpLengthForCborBytes(bytes: number): number {
  const probe = 100_000; // same 4-byte string-length header as the targets used
  const length = bytes - (exampleCborWithHelp(probe).length - probe);
  expect(exampleCborWithHelp(length).length).toBe(bytes);
  return length;
}

/**
 * A valid synthetic export exactly `chars` long. Stored DEFLATE blocks
 * (level 0) make the encoded length track the Help length.
 */
export function exportOfLength(chars: number): { encoded: string; helpLength: number } {
  let helpLength = Math.floor(((chars - 6) * 3) / 4) - 2_000;
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const encoded = gse3StringOf(exampleCborWithHelp(helpLength), 0);
    const deltaChars = chars - encoded.length;
    if (deltaChars === 0) return { encoded, helpLength };
    const step = Math.trunc((deltaChars * 3) / 4);
    helpLength += step !== 0 ? step : Math.sign(deltaChars);
  }
  throw new Error(`could not build a synthetic export of exactly ${chars} characters`);
}

/** Routed to `codec/legacy/`: LegacyDecodeError, or NotImplementedError("M1-04") until M1-04. */
export function isLegacyRoute(error: unknown): boolean {
  return (
    error instanceof LegacyDecodeError ||
    (error instanceof NotImplementedError && error.ticket === "M1-04")
  );
}

/**
 * One of the codec's typed refusals, including M1-02's `Cbor…Error` classes.
 * `NotImplementedError("M1-03")` — what every stub throws today — is not one,
 * so a grader built on this fails until M1-03.
 */
export function isTypedCodecError(error: unknown): boolean {
  return (
    error instanceof MalformedExportError ||
    error instanceof UnknownPrefixError ||
    error instanceof ProtectedContentError ||
    error instanceof SizeLimitError ||
    isLegacyRoute(error) ||
    (error instanceof Error &&
      error.name !== "CborWalkError" &&
      /^Cbor[A-Za-z]*Error$/.test(error.name))
  );
}

/** Deterministic, effectively incompressible Base64-alphabet text (LCG, top 6 bits). */
export function pseudoRandomBase64(length: number, seed = 0x2545f491): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const out = new Array<string>(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = alphabet[state >>> 26] as string;
  }
  return out.join("");
}
