/**
 * A minimal, dependency-free ZIP writer (M7-03).
 *
 * The addon-pack is a handful of small text files (a `.toc` and one `.lua`),
 * so this uses the ZIP **store** method (no compression): a local file header
 * and data per entry, then a central directory and an end-of-central-directory
 * record. That is the whole of what a WoW client's unzip — or any unzip tool —
 * needs to expand the pack into an AddOns folder. Store keeps this pure
 * TypeScript with no new dependency and no Node-only API, so it runs in the
 * browser where the player downloads the file.
 *
 * The output is deterministic: entries are written in the order given and every
 * header carries the same fixed DOS timestamp, so a byte-for-byte test can
 * assert the archive. Nothing here interprets the file contents; the pack
 * generator owns the `!GSE3!` invariant.
 */

const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const CENTRAL_DIRECTORY_SIG = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIG = 0x06054b50;

/** ZIP version-needed / version-made-by: 2.0, the store/deflate baseline. */
const ZIP_VERSION = 20;

/**
 * A fixed DOS date-time (2020-01-01 00:00:00) so archives are reproducible.
 * DOS time packs into 16 bits (hour<<11 | minute<<5 | second/2) and DOS date
 * into 16 bits ((year-1980)<<9 | month<<5 | day).
 */
const DOS_TIME = 0;
const DOS_DATE = ((2020 - 1980) << 9) | (1 << 5) | 1;

/** One file to place in the archive. `path` uses forward slashes. */
export interface ZipEntry {
  path: string;
  bytes: Uint8Array;
}

const CRC_TABLE = buildCrcTable();

function buildCrcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

/** Standard CRC-32 (the polynomial ZIP uses), returned as an unsigned 32-bit int. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    const index = (crc ^ (bytes[i] ?? 0)) & 0xff;
    crc = (CRC_TABLE[index] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** UTF-8 encode, working the same in the browser and in Node/Vitest. */
const utf8 = new TextEncoder();

interface PlacedEntry {
  nameBytes: Uint8Array;
  bytes: Uint8Array;
  crc: number;
  offset: number;
}

/**
 * Build a ZIP archive (store method) from `entries`, in order. Throws on a
 * duplicate path or a path with a backslash or leading slash, both of which a
 * WoW AddOns unzip would place unpredictably.
 */
export function createZip(entries: readonly ZipEntry[]): Uint8Array {
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.path.length === 0) throw new Error("createZip: empty entry path");
    if (entry.path.includes("\\") || entry.path.startsWith("/")) {
      throw new Error(`createZip: invalid entry path ${JSON.stringify(entry.path)}`);
    }
    if (seen.has(entry.path)) {
      throw new Error(`createZip: duplicate entry path ${JSON.stringify(entry.path)}`);
    }
    seen.add(entry.path);
  }

  const localChunks: Uint8Array[] = [];
  const placed: PlacedEntry[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = utf8.encode(entry.path);
    const crc = crc32(entry.bytes);
    const header = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, LOCAL_FILE_HEADER_SIG, true);
    view.setUint16(4, ZIP_VERSION, true);
    view.setUint16(6, 0, true); // general purpose flags
    view.setUint16(8, 0, true); // method 0 = store
    view.setUint16(10, DOS_TIME, true);
    view.setUint16(12, DOS_DATE, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, entry.bytes.length, true); // compressed size
    view.setUint32(22, entry.bytes.length, true); // uncompressed size
    view.setUint16(26, nameBytes.length, true);
    view.setUint16(28, 0, true); // extra field length
    header.set(nameBytes, 30);

    localChunks.push(header, entry.bytes);
    placed.push({ nameBytes, bytes: entry.bytes, crc, offset });
    offset += header.length + entry.bytes.length;
  }

  const centralStart = offset;
  const centralChunks: Uint8Array[] = [];
  for (const entry of placed) {
    const record = new Uint8Array(46 + entry.nameBytes.length);
    const view = new DataView(record.buffer);
    view.setUint32(0, CENTRAL_DIRECTORY_SIG, true);
    view.setUint16(4, ZIP_VERSION, true); // version made by
    view.setUint16(6, ZIP_VERSION, true); // version needed
    view.setUint16(8, 0, true); // flags
    view.setUint16(10, 0, true); // method store
    view.setUint16(12, DOS_TIME, true);
    view.setUint16(14, DOS_DATE, true);
    view.setUint32(16, entry.crc, true);
    view.setUint32(20, entry.bytes.length, true);
    view.setUint32(24, entry.bytes.length, true);
    view.setUint16(28, entry.nameBytes.length, true);
    view.setUint16(30, 0, true); // extra
    view.setUint16(32, 0, true); // comment
    view.setUint16(34, 0, true); // disk number start
    view.setUint16(36, 0, true); // internal attributes
    view.setUint32(38, 0, true); // external attributes
    view.setUint32(42, entry.offset, true);
    record.set(entry.nameBytes, 46);
    centralChunks.push(record);
    offset += record.length;
  }
  const centralSize = offset - centralStart;

  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, END_OF_CENTRAL_DIRECTORY_SIG, true);
  endView.setUint16(4, 0, true); // disk number
  endView.setUint16(6, 0, true); // central dir disk
  endView.setUint16(8, placed.length, true); // entries on this disk
  endView.setUint16(10, placed.length, true); // total entries
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, centralStart, true);
  endView.setUint16(20, 0, true); // comment length

  return concat([...localChunks, ...centralChunks, end]);
}

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
