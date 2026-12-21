/**
 * Request-cap enforcement for the AI server routes (plan §8: "request size
 * caps").
 *
 * Every AI route reads its body through {@link readBodyWithinCap} so a body is
 * bounded twice: once by the `Content-Length` header (a fast reject before a
 * single byte is buffered) and once by the actual decoded byte length (a lying
 * or absent header cannot get past the second check). The returned text is
 * still untrusted: the routes parse it with Zod and validate any model-shaped
 * content with `@gse/core` — it never reaches `eval`, a URL, a path or a write.
 */

/** Raised when a request body exceeds the configured cap. Maps to HTTP 413. */
export class RequestTooLargeError extends Error {
  constructor(
    readonly bytes: number,
    readonly maxBytes: number,
  ) {
    super(`Request body of ${bytes} bytes exceeds the ${maxBytes}-byte cap`);
    this.name = "RequestTooLargeError";
  }
}

/** The minimal request surface the cap reader needs; `Request` satisfies it. */
export interface CappedRequest {
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

/**
 * Read a request body as text, refusing anything over `maxBytes`.
 *
 * @throws {RequestTooLargeError} when `Content-Length` declares, or the body
 * decodes to, more than `maxBytes`.
 */
export async function readBodyWithinCap(request: CappedRequest, maxBytes: number): Promise<string> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const declaredBytes = Number(declared);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      throw new RequestTooLargeError(declaredBytes, maxBytes);
    }
  }

  const text = await request.text();
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes > maxBytes) {
    throw new RequestTooLargeError(bytes, maxBytes);
  }
  return text;
}
