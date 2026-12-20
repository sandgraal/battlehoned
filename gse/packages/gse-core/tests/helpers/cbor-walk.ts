/**
 * A reference CBOR *reader* for graders. It is not the package codec and must
 * never be imported from `src/`.
 *
 * It exists so byte-level claims ("`Versions` keys are major type 0",
 * "`Actions` is major type 4", "no `Checksum` key is emitted") are checked
 * against the bytes the encoder produced rather than against a JS object the
 * code under test also produced. It keeps the major type of every node, reads
 * only the RFC 8949 subset `docs/GSE_FORMAT.md` §1.1 allows, and throws on
 * tags, indefinite lengths and trailing bytes. Self-tested against RFC 8949
 * Appendix A in `cbor-walk.test.ts`.
 */
import { deflateRawSync, inflateRawSync } from "node:zlib";

export type CborNode =
  | { major: 0; value: number }
  | { major: 1; value: number }
  | { major: 2; bytes: Uint8Array; text: string }
  | { major: 3; text: string }
  | { major: 4; items: CborNode[] }
  | { major: 5; entries: [CborNode, CborNode][] }
  | { major: 7; value: boolean | null | undefined | number };

export class CborWalkError extends Error {
  override name = "CborWalkError";
}

const utf8 = new TextDecoder("utf-8");

function halfFloat(raw: number): number {
  const sign = raw & 0x8000 ? -1 : 1;
  const exponent = (raw >> 10) & 0x1f;
  const mantissa = raw & 0x3ff;
  if (exponent === 0) return sign * mantissa * 2 ** -24;
  if (exponent === 31) return mantissa === 0 ? sign * Infinity : NaN;
  return sign * (mantissa + 1024) * 2 ** (exponent - 25);
}

export function walkCbor(bytes: Uint8Array): CborNode {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;

  const need = (n: number): void => {
    if (offset + n > bytes.length) throw new CborWalkError(`truncated at byte ${offset}`);
  };

  const argument = (info: number): number => {
    if (info < 24) return info;
    switch (info) {
      case 24: {
        need(1);
        const v = view.getUint8(offset);
        offset += 1;
        return v;
      }
      case 25: {
        need(2);
        const v = view.getUint16(offset);
        offset += 2;
        return v;
      }
      case 26: {
        need(4);
        const v = view.getUint32(offset);
        offset += 4;
        return v;
      }
      case 27: {
        need(8);
        const v = view.getBigUint64(offset);
        offset += 8;
        if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new CborWalkError("argument too large");
        return Number(v);
      }
      case 31:
        throw new CborWalkError(`indefinite length at byte ${offset - 1}`);
      default:
        throw new CborWalkError(`reserved additional info ${info} at byte ${offset - 1}`);
    }
  };

  const item = (depth: number): CborNode => {
    if (depth > 1000) throw new CborWalkError("nesting deeper than 1000");
    need(1);
    const initial = view.getUint8(offset);
    offset += 1;
    const major = initial >> 5;
    const info = initial & 0x1f;
    switch (major) {
      case 0:
        return { major: 0, value: argument(info) };
      case 1:
        return { major: 1, value: -1 - argument(info) };
      case 2:
      case 3: {
        const length = argument(info);
        need(length);
        const slice = bytes.subarray(offset, offset + length);
        offset += length;
        return major === 2
          ? { major: 2, bytes: slice, text: utf8.decode(slice) }
          : { major: 3, text: utf8.decode(slice) };
      }
      case 4: {
        const length = argument(info);
        const items: CborNode[] = [];
        for (let i = 0; i < length; i += 1) items.push(item(depth + 1));
        return { major: 4, items };
      }
      case 5: {
        const length = argument(info);
        const entries: [CborNode, CborNode][] = [];
        for (let i = 0; i < length; i += 1) entries.push([item(depth + 1), item(depth + 1)]);
        return { major: 5, entries };
      }
      case 6:
        throw new CborWalkError(`tag at byte ${offset - 1}; GSE CBOR carries no tags`);
      default: {
        switch (info) {
          case 20:
            return { major: 7, value: false };
          case 21:
            return { major: 7, value: true };
          case 22:
            return { major: 7, value: null };
          case 23:
            return { major: 7, value: undefined };
          case 25: {
            need(2);
            const v = halfFloat(view.getUint16(offset));
            offset += 2;
            return { major: 7, value: v };
          }
          case 26: {
            need(4);
            const v = view.getFloat32(offset);
            offset += 4;
            return { major: 7, value: v };
          }
          case 27: {
            need(8);
            const v = view.getFloat64(offset);
            offset += 8;
            return { major: 7, value: v };
          }
          default:
            throw new CborWalkError(`unsupported simple value ${info} at byte ${offset - 1}`);
        }
      }
    }
  };

  const root = item(0);
  if (offset !== bytes.length) {
    throw new CborWalkError(`${bytes.length - offset} trailing bytes after the root item`);
  }
  return root;
}

/** The text of a string-ish node (major 2 or 3), else `undefined`. */
export function keyText(node: CborNode | undefined): string | undefined {
  return node?.major === 2 || node?.major === 3 ? node.text : undefined;
}

export function asArray(node: CborNode | undefined, where: string): CborNode[] {
  if (node === undefined || node.major !== 4) {
    throw new CborWalkError(`${where}: expected a CBOR array (major 4), got major ${node?.major}`);
  }
  return node.items;
}

export function asMap(node: CborNode | undefined, where: string): [CborNode, CborNode][] {
  if (node === undefined || node.major !== 5) {
    throw new CborWalkError(`${where}: expected a CBOR map (major 5), got major ${node?.major}`);
  }
  return node.entries;
}

/** The value under a string key of a CBOR map; throws when absent. */
export function mapGet(node: CborNode | undefined, key: string, where = key): CborNode {
  const hit = asMap(node, where).find(([k]) => keyText(k) === key);
  if (!hit) throw new CborWalkError(`${where}: no key ${JSON.stringify(key)}`);
  return hit[1];
}

/** The value under an unsigned-integer key (major 0) of a CBOR map; throws when absent. */
export function mapGetInteger(node: CborNode | undefined, key: number, where: string): CborNode {
  const hit = asMap(node, where).find(([k]) => k.major === 0 && k.value === key);
  if (!hit) throw new CborWalkError(`${where}: no unsigned-integer key ${key}`);
  return hit[1];
}

/** Every map entry in the tree, depth first, with a dotted path for messages. */
export function* mapEntries(
  node: CborNode,
  path = "$",
): Generator<{ key: CborNode; value: CborNode; path: string }> {
  if (node.major === 4) {
    for (const [i, child] of node.items.entries()) yield* mapEntries(child, `${path}[${i}]`);
  } else if (node.major === 5) {
    for (const [key, value] of node.entries) {
      const label = keyText(key) ?? (key.major === 0 ? String(key.value) : `<major ${key.major}>`);
      const childPath = `${path}.${label}`;
      yield { key, value, path: childPath };
      yield* mapEntries(value, childPath);
    }
  }
}

/**
 * The CBOR tree inside a `!GSE3!` string, read with Node's own zlib and Base64
 * so none of the package's codec is involved.
 */
export function cborOfExport(encoded: string): CborNode {
  if (!encoded.startsWith("!GSE3!") || encoded.startsWith("!GSE3!+")) {
    throw new CborWalkError(`not a plain !GSE3! string: ${JSON.stringify(encoded.slice(0, 8))}`);
  }
  return walkCbor(inflateRawSync(Buffer.from(encoded.slice(6), "base64")));
}

const utf8Encoder = new TextEncoder();

/** A CBOR byte-string (major 2) node for `text`, the form GSE emits strings in. */
export function cborString(text: string): CborNode {
  return { major: 2, bytes: utf8Encoder.encode(text), text };
}

/**
 * Serialise a node tree with the shortest argument encoding (floats as
 * float64). Used only to hand-build synthetic inputs for graders, never to
 * judge the codec's output.
 */
export function writeCbor(node: CborNode): Uint8Array {
  const chunks: Uint8Array[] = [];
  const head = (major: number, argument: number): void => {
    const initial = major << 5;
    if (argument < 24) {
      chunks.push(Uint8Array.of(initial | argument));
    } else if (argument < 0x100) {
      chunks.push(Uint8Array.of(initial | 24, argument));
    } else if (argument < 0x10000) {
      chunks.push(Uint8Array.of(initial | 25, argument >> 8, argument & 0xff));
    } else if (argument < 0x100000000) {
      const bytes = new Uint8Array(5);
      bytes[0] = initial | 26;
      new DataView(bytes.buffer).setUint32(1, argument);
      chunks.push(bytes);
    } else {
      const bytes = new Uint8Array(9);
      bytes[0] = initial | 27;
      new DataView(bytes.buffer).setBigUint64(1, BigInt(argument));
      chunks.push(bytes);
    }
  };
  const visit = (current: CborNode): void => {
    switch (current.major) {
      case 0:
        head(0, current.value);
        return;
      case 1:
        head(1, -1 - current.value);
        return;
      case 2:
        head(2, current.bytes.length);
        chunks.push(current.bytes);
        return;
      case 3: {
        const bytes = utf8Encoder.encode(current.text);
        head(3, bytes.length);
        chunks.push(bytes);
        return;
      }
      case 4:
        head(4, current.items.length);
        current.items.forEach(visit);
        return;
      case 5:
        head(5, current.entries.length);
        for (const [key, value] of current.entries) {
          visit(key);
          visit(value);
        }
        return;
      case 7: {
        const { value } = current;
        if (value === false) chunks.push(Uint8Array.of(0xf4));
        else if (value === true) chunks.push(Uint8Array.of(0xf5));
        else if (value === null) chunks.push(Uint8Array.of(0xf6));
        else if (value === undefined) chunks.push(Uint8Array.of(0xf7));
        else {
          const bytes = new Uint8Array(9);
          bytes[0] = 0xfb;
          new DataView(bytes.buffer).setFloat64(1, value);
          chunks.push(bytes);
        }
        return;
      }
    }
  };
  visit(node);
  return Buffer.concat(chunks);
}

/** `!GSE3!` + standard Base64 of Node's raw DEFLATE of `cbor` — for synthetic inputs. */
export function gse3StringOf(cbor: Uint8Array, level = 6): string {
  return `!GSE3!${deflateRawSync(cbor, { level }).toString("base64")}`;
}

/** Replace the value under a string key of a CBOR map, or append the entry. */
export function setMapValue(map: CborNode | undefined, key: string, value: CborNode): void {
  const entries = asMap(map, key);
  const hit = entries.find(([k]) => keyText(k) === key);
  if (hit) hit[1] = value;
  else entries.push([cborString(key), value]);
}
