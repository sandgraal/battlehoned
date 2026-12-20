/**
 * The GitHub Pages base-path check `next.config.ts` runs before a static
 * export.
 *
 * `NEXT_BASE_PATH` comes from the Pages workflow (`actions/configure-pages`'
 * `base_path` output) and becomes Next's `basePath` and `assetPrefix`: a
 * prefix on every asset URL in the exported HTML. It is checked against an
 * allow-list, not trusted. A valid base path is `""` (a site served from the
 * root) or one or more `/segment`s, where a segment is built only from the RFC
 * 3986 unreserved characters `A-Z a-z 0-9 . _ ~ -` (a superset of what a
 * GitHub repository name may contain) and is never `.` or `..`. There is no
 * trailing slash and no empty segment, so `//host` cannot pass. Quotes,
 * backslashes, angle brackets, whitespace, `%`, `?`, `#`, a URL scheme,
 * control characters and bidi overrides all fail the build instead of reaching
 * the HTML.
 *
 * No Next imports, so the Vitest suite can exercise it directly.
 */
export const BASE_PATH_SHAPE = /^(?:\/(?!\.\.?(?:\/|$))[A-Za-z0-9._~-]+)*$/;

/** Whether `value` is an allowed Pages base path (see {@link BASE_PATH_SHAPE}). */
export function isPagesBasePath(value: string): boolean {
  return BASE_PATH_SHAPE.test(value);
}

/** JSON-quote a value for an error message, escaping everything outside printable ASCII. */
function quoteForMessage(value: string): string {
  return JSON.stringify(value).replace(
    /[^\x20-\x7e]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/**
 * The base path to export with: `value` when it is set (including `""`),
 * `fallback` when it is `undefined`. Throws when the chosen value is not an
 * allowed base path.
 */
export function pagesBasePath(value: string | undefined, fallback: string): string {
  const basePath = value ?? fallback;
  if (!isPagesBasePath(basePath)) {
    throw new Error(
      `NEXT_BASE_PATH must be "" or "/segment[/segment...]" using only A-Z a-z 0-9 . _ ~ -, ` +
        `with no trailing slash and no "." or ".." segment; got ${quoteForMessage(basePath)}`,
    );
  }
  return basePath;
}
