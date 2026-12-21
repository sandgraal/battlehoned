/**
 * `codec/deflate.ts` — raw DEFLATE (RFC 1951, no zlib or gzip header), the
 * `C_EncodingUtil.CompressString` / `DecompressString` default method
 * (`docs/GSE_FORMAT.md` §1.1).
 *
 * `decode()` is synchronous, so the `CompressionStream('deflate-raw')` path the
 * plan sketched cannot be used; pako (a zlib port, browser-safe, no Node API)
 * is the one implementation. Inflation drives pako's low-level `zlibInflate`
 * with our own output buffer so the 4 MiB cap (§9) is enforced *while*
 * inflating: the buffer never grows past `maxBytes + 1`, a bomb is refused the
 * moment it produces one byte too many, and nothing is allocated after the
 * fact. Trailing bytes after the final block and a second stream are refused;
 * every zlib failure is `MalformedExportError`.
 */
import {
  deflateRaw as pakoDeflateRaw,
  Z_BUF_ERROR,
  Z_NO_FLUSH,
  Z_OK,
  Z_STREAM_END,
  ZStream,
  zlibInflate,
  zlibInflateEnd,
  zlibInflateInit2,
} from "pako";

import { MalformedExportError, SizeLimitError } from "./errors";

/** Raw DEFLATE window: `windowBits = -15`, no wrapper. */
const RAW_WINDOW_BITS = -15;
const INITIAL_OUTPUT = 64 * 1024;

/** Raw DEFLATE of `bytes` at the best compression level. */
export function deflateRaw(bytes: Uint8Array): Uint8Array {
  return pakoDeflateRaw(bytes, { level: 9 });
}

/**
 * Inflate exactly one raw DEFLATE stream from `bytes`, refusing output past
 * `maxBytes` as `SizeLimitError("inflated", maxBytes)` while inflating.
 *
 * @throws MalformedExportError for a stream that is truncated, corrupt,
 *   wrapped (zlib/gzip header) or followed by any byte.
 */
export function inflateRaw(bytes: Uint8Array, maxBytes: number): Uint8Array {
  if (!Number.isInteger(maxBytes) || maxBytes < 1) {
    throw new TypeError("inflateRaw: maxBytes must be a positive integer");
  }
  const strm = new ZStream();
  if (zlibInflateInit2(strm, RAW_WINDOW_BITS) !== Z_OK) {
    throw new Error("inflateRaw: could not initialise the inflater");
  }
  strm.input = bytes;
  strm.next_in = 0;
  strm.avail_in = bytes.length;

  // One byte more than the cap is enough to know the cap was exceeded.
  const ceiling = maxBytes + 1;
  let out = new Uint8Array(Math.min(ceiling, Math.max(INITIAL_OUTPUT, bytes.length * 4)));
  let used = 0;
  try {
    for (;;) {
      if (used === out.length) {
        if (out.length >= ceiling) throw new SizeLimitError("inflated", maxBytes);
        const grown = new Uint8Array(Math.min(ceiling, out.length * 2));
        grown.set(out);
        out = grown;
      }
      strm.output = out;
      strm.next_out = used;
      strm.avail_out = out.length - used;
      const status = zlibInflate(strm, Z_NO_FLUSH);
      used = strm.next_out;
      if (used > maxBytes) throw new SizeLimitError("inflated", maxBytes);
      if (status === Z_STREAM_END) break;
      if (status === Z_OK || status === Z_BUF_ERROR) {
        if (strm.avail_out === 0) continue; // out of room: grow and go on
        if (strm.avail_in === 0) {
          throw new MalformedExportError("DEFLATE stream is truncated: no final block");
        }
        if (status === Z_BUF_ERROR) {
          throw new MalformedExportError("DEFLATE stream made no progress");
        }
        continue;
      }
      throw new MalformedExportError(`DEFLATE stream is corrupt: ${describe(strm.msg)}`);
    }
    if (strm.avail_in > 0) {
      throw new MalformedExportError(
        `${strm.avail_in} byte(s) follow the end of the DEFLATE stream`,
      );
    }
  } finally {
    zlibInflateEnd(strm);
  }
  return out.slice(0, used);
}

/** zlib's message, bounded, or a placeholder. */
function describe(message: string | undefined): string {
  if (typeof message !== "string" || message === "") return "invalid data";
  return message.length > 80 ? `${message.slice(0, 80)}…` : message;
}
