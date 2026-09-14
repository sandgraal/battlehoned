/**
 * Shared inputs for the legacy decoder graders (M1-04T): byte and 6-bit text
 * builders, LZW code streams, AceSerializer record text, and the error helpers
 * the graders share.
 *
 * Nothing here calls the code under test. Every input built here is
 * **synthetic**. Each builder says which algorithm it follows (GSE's 6-bit
 * packer, `Serialisation.lua:147-172` at `f336a08d`; LibCompress r83 `encode`,
 * `LibCompress.lua:100-120` at `ebe8f389`), and every expected value a grader
 * pins that a real library can produce was checked against LibCompress
 * `ebe8f389` and AceSerializer-3.0 `88e0a173` under Lua 5.4 before it was
 * written down. No Lua and no GSE text is committed.
 */
import { expect } from "vitest";

import { LegacyDecodeError } from "../../src/codec/legacy/index";

/** Raw legacy input cap, in characters (`docs/GSE_FORMAT.md` §9). */
export const MAX_INPUT_CHARS = 1_048_576;
/** Default decompressed output cap, in bytes (§9). */
export const MAX_OUTPUT_BYTES = 4_194_304;
/** AceSerializer nesting cap, in tables (§9). */
export const MAX_ACE_DEPTH = 100;
/** AceSerializer item cap: every key, value and table is one item (§9). */
export const MAX_ACE_ITEMS = 262_144;

export function bytes(...values: number[]): Uint8Array {
  return Uint8Array.from(values);
}

export function hex(text: string): Uint8Array {
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(text.slice(2 * i, 2 * i + 2), 16);
  }
  return out;
}

/** Single-byte characters only. */
export function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

export function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789()";

/**
 * GSE's 6-bit packer (`docs/GSE_FORMAT.md` §1.6): little-endian, each byte's
 * bits above those already buffered, `ceil(8n / 6)` characters, the unused top
 * bits of the last character zero. Test data construction only: the decoder is
 * the code under test, the encoder is not.
 */
export function sixBit(data: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < data.length; i += 3) {
    const left = Math.min(3, data.length - i);
    const value = (data[i] ?? 0) | ((data[i + 1] ?? 0) << 8) | ((data[i + 2] ?? 0) << 16);
    for (let k = 0; k <= left; k += 1) {
      parts.push(ALPHABET.charAt((value >> (6 * k)) & 63));
    }
  }
  return parts.join("");
}

/**
 * `(` and `)` sit at 62 and 63 only as **verify** (`docs/GSE_FORMAT.md` §8), so
 * no grader outside the two skipped ones may depend on them.
 */
export const hasParens = (text: string): boolean => /[()]/.test(text);

/** `payload` as a LibCompress `\001` store stream. */
export function storeStream(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(payload.length + 1);
  out[0] = 1;
  out.set(payload, 1);
  return out;
}

/** AceSerializer text as a `\001` store payload in 6-bit text: what `decodeLegacy` reads. */
export function storeText(ace: string): string {
  return sixBit(storeStream(utf8(ace)));
}

/**
 * `[2, 0x61]`, then for each j < n the LZW code `c = 256 + j` as LibCompress
 * writes it: `0xfe, (c % 255) + 1, floor(c / 255) + 1`. Every code is the next
 * dictionary index, so code j inflates to j + 2 bytes of `a`: `n` codes give
 * `1 + 2n + n(n - 1) / 2` bytes. `kwkwk(2894)` is 4,191,960; `kwkwk(2895)` is
 * 4,194,856, past the 4 MiB cap.
 *
 * Its 6-bit text always contains `)`: every `0xfe` sits at an offset ≡ 2 (mod 3),
 * where it becomes character 63. Use `lzwParenFree` for pipeline inputs.
 */
export function kwkwk(n: number): Uint8Array {
  const out = new Uint8Array(2 + 3 * n);
  out[0] = 2;
  out[1] = 0x61;
  for (let j = 0; j < n; j += 1) {
    const c = 256 + j;
    out.set([0xfe, (c % 255) + 1, Math.floor(c / 255) + 1], 2 + 3 * j);
  }
  return out;
}

/**
 * One LZW code as LibCompress `encode` writes it (`LibCompress.lua:100-120`):
 * 1-249 as one byte; otherwise `256 - digits` then the base-255 digits, low
 * first, each + 1. Code 65024 is `fe ff ff`; 65025 is `fd 01 01 02`.
 */
export function lzwCodeBytes(code: number): number[] {
  const digits: number[] = [];
  let rest = code;
  do {
    digits.push(rest % 255);
    rest = Math.floor(rest / 255);
  } while (rest > 0);
  const [only] = digits;
  if (digits.length === 1 && only !== undefined && only > 0 && only < 250) return [only];
  return [256 - digits.length, ...digits.map((digit) => digit + 1)];
}

/** Every 6-bit character fully determined by `out` + `extra` (from the group `out` ends in) is below 62. */
function parenFreeTail(out: number[], extra: number[]): boolean {
  const known = out.length + extra.length;
  const at = (i: number): number | undefined =>
    i < out.length ? out[i] : i < known ? extra[i - out.length] : undefined;
  for (let group = Math.floor(out.length / 3); 3 * group < known; group += 1) {
    const b0 = at(3 * group) ?? 0;
    const b1 = at(3 * group + 1);
    const b2 = at(3 * group + 2);
    if ((b0 & 63) >= 62) return false;
    if (b1 !== undefined && ((b0 >> 6) | ((b1 & 15) << 2)) >= 62) return false;
    if (b1 !== undefined && b2 !== undefined && ((b1 >> 4) | ((b2 & 3) << 4)) >= 62) return false;
    if (b2 !== undefined && b2 >> 2 >= 62) return false;
  }
  return true;
}

interface TrieNode {
  next: Map<number, TrieNode>;
  codes: number[];
}

/**
 * A `\002` LZW stream that LibCompress `DecompressLZW` (`LibCompress.lua:194-233`)
 * inflates to exactly `plain`, and whose 6-bit text has no `(` or `)`.
 *
 * It mirrors the decoder's dictionary: after every code but the first, the
 * entry at the next index is the previous output plus the first byte of this
 * one. At each step it emits the longest dictionary entry that prefixes the rest
 * of `plain` and whose code bytes keep the 6-bit text paren-free, falling back
 * to shorter entries; a single-byte literal is always available for the plain
 * texts the graders use (`a`, `^`, `1`, `T`, `t`), which never produce 62 or 63
 * in any position. It only emits codes already in the dictionary.
 */
export function lzwParenFree(plain: Uint8Array): Uint8Array {
  const root: TrieNode = { next: new Map(), codes: [] };
  for (let byte = 0; byte < 256; byte += 1) {
    root.next.set(byte, { next: new Map(), codes: [byte] });
  }
  const out: number[] = [2];
  let nextIndex = 256;
  let position = 0;
  let previous: TrieNode | undefined;
  while (position < plain.length) {
    const path: TrieNode[] = [];
    let node: TrieNode | undefined = root;
    for (let i = position; i < plain.length && node !== undefined; i += 1) {
      node = node.next.get(plain[i] ?? -1);
      if (node !== undefined) path.push(node);
    }
    let chosen: { node: TrieNode; code: number[]; length: number } | undefined;
    for (let depth = path.length - 1; depth >= 0 && chosen === undefined; depth -= 1) {
      const candidate = path[depth] as TrieNode;
      for (const code of candidate.codes) {
        const encoded = lzwCodeBytes(code);
        if (parenFreeTail(out, encoded)) {
          chosen = { node: candidate, code: encoded, length: depth + 1 };
          break;
        }
      }
    }
    if (chosen === undefined) throw new Error(`lzwParenFree: no paren-free code at ${position}`);
    if (previous !== undefined) {
      const first = plain[position] ?? -1;
      let child = previous.next.get(first);
      if (child === undefined) {
        child = { next: new Map(), codes: [] };
        previous.next.set(first, child);
      }
      child.codes.push(nextIndex);
      nextIndex += 1;
    }
    out.push(...chosen.code);
    position += chosen.length;
    previous = chosen.node;
  }
  return Uint8Array.from(out);
}

/**
 * The three-digit LZW code form at its lower boundary. Literals `L(m) =
 * (m % 249) + 1` for m = 0..64770 fill the dictionary so that index
 * `255 + m` holds `L(m - 1) L(m)`; the last literal makes the next index 65026.
 * Then code 65024 (`fe ff ff`, the largest two-digit code) inflates to
 * `L(64768) L(64769)` = 29, 30, and code 65025 (`fd 01 01 02`, the smallest
 * three-digit code) to `L(64769) L(64770)` = 30, 31.
 */
export function lzwThreeDigitBoundary(): { stream: Uint8Array; plain: Uint8Array } {
  const literals = Array.from({ length: 64_771 }, (_, m) => (m % 249) + 1);
  return {
    stream: Uint8Array.from([2, ...literals, 0xfe, 0xff, 0xff, 0xfd, 0x01, 0x01, 0x02]),
    plain: Uint8Array.from([...literals, 29, 30, 30, 31]),
  };
}

/** `"^1" + "^T^t".repeat(tables) + "^^"` as bytes: `tables` items (§9 counts each table). */
export function emptyTablesText(tables: number): Uint8Array {
  const out = new Uint8Array(4 + 4 * tables);
  out.set(ascii("^1"), 0);
  const table = ascii("^T^t");
  for (let i = 0; i < tables; i += 1) out.set(table, 2 + 4 * i);
  out.set(ascii("^^"), out.length - 2);
  return out;
}

/**
 * `depth` nested tables, each the value at key 1 of its parent:
 * `^1 (^T^N1)×(depth-1) ^T^t (^t)×(depth-1) ^^`.
 */
export function nestedTablesText(depth: number): string {
  return `^1${"^T^N1".repeat(depth - 1)}^T^t${"^t".repeat(depth - 1)}^^`;
}

/** Ace text of the ADR-0011 polluters: `{__proto__={polluted=true}, constructor={prototype={polluted=true}}, prototype=1}`. */
export const POLLUTER_TABLE =
  "^T^S__proto__^T^Spolluted^B^t^Sconstructor^T^Sprototype^T^Spolluted^B^t^t^Sprototype^N1^t";

/** A `{name, sequence}` record (`GSE.EncodeMessage`) whose sequence table holds `sequencePairs`. */
export function aceRecord(name: string, sequencePairs: string): string {
  return `^1^T^N1^S${name}^N2^T${sequencePairs}^t^t^^`;
}

/** GSE2 sequence pairs (`MacroVersions`), `keyPress` as the first version's `KeyPress` table. */
export function gse2Pairs(keyPress = "^T^N1^S/targetenemy^t"): string {
  return (
    "^SAuthor^SFixture@Realm^SSpecID^N70^SMacroVersions^T^N1^T^N1^S/startattack" +
    `^SStepFunction^SSequential^SKeyPress${keyPress}^t^t`
  );
}

/**
 * GSE3 sequence pairs with `MetaData` and `Versions = {[1] = {Actions = {action}}}`,
 * so the model paths match the Ace nesting and no key rename is assumed.
 * `metaData` and `action` are extra Ace key/value pairs appended to each table.
 */
export function gse3Pairs(metaData = "", action = ""): string {
  return (
    `^SMetaData^T^SName^SSAM_FIXTURE^SSpecID^N62^SDefault^N1^SGSEVersion^N3227${metaData}^t` +
    `^SVersions^T^N1^T^SActions^T^N1^T^SType^SAction^Stype^Smacro^Smacro^S/startattack${action}^t^t^t^t`
  );
}

/** The value `fn` throws, or `undefined`. */
export function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
}

/** What `fn` throws and how long it took, in milliseconds. */
export function timed(fn: () => unknown): { error: unknown; ms: number } {
  const start = performance.now();
  const error = thrown(fn);
  return { error, ms: performance.now() - start };
}

/**
 * Require `fn` to throw a `type` that is also a `LegacyDecodeError`, with a
 * message under 200 characters (§9).
 */
export function caught<T extends Error>(
  fn: () => unknown,
  type: abstract new (...args: never[]) => T,
): T {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(type);
  expect(error).toBeInstanceOf(LegacyDecodeError);
  expect((error as Error).message.length).toBeLessThan(200);
  return error as T;
}

export const prototypeSnapshot = (): string[] =>
  Object.getOwnPropertyNames(Object.prototype).sort();
