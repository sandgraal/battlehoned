import { describe, expect, it } from "vitest";

import { BASE_PATH_SHAPE, isPagesBasePath, pagesBasePath } from "./pages-base-path";

const FALLBACK = "/GSE-Architect";

// Non-printable inputs are built from code points so this source file stays
// plain ASCII: no raw control or bidi character sits in it.
const NUL = String.fromCharCode(0x0000);
const TAB = String.fromCharCode(0x0009);
const NBSP = String.fromCharCode(0x00a0);
const RLO = String.fromCharCode(0x202e); // RIGHT-TO-LEFT OVERRIDE

/** Everything outside printable ASCII (space through tilde). */
const NON_PRINTABLE_ASCII = /[^ -~]/;

/** Test-name label that keeps control and bidi characters out of the reporter output. */
function label(value: string): string {
  return JSON.stringify(value).replace(
    new RegExp(NON_PRINTABLE_ASCII.source, "g"),
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

const REJECTED: readonly string[] = [
  // Dot segments.
  "/..",
  "/a/../b",
  "/.",
  "/a/.",
  "/a/..",
  // Characters that could break out of an attribute or a URL.
  '/a"b',
  "/a'b",
  "/\\evil.com",
  "/a\\b",
  "/a<b>",
  "/a b",
  `/a${TAB}b`,
  `/a${NBSP}b`,
  `/a${RLO}b`,
  `/a${NUL}b`,
  "/a%2e%2e",
  "/a?b",
  "/a#b",
  // Not a path of non-empty segments.
  "//evil.com",
  "https://x",
  "/",
  "/a/",
  "/a//b",
  "a",
];

const ACCEPTED: readonly string[] = ["", "/GSE-Architect", "/a.b~c-d_e", "/a/b"];

describe("isPagesBasePath", () => {
  for (const value of REJECTED) {
    it(`rejects ${label(value)}`, () => {
      expect(isPagesBasePath(value)).toBe(false);
    });
  }

  for (const value of ACCEPTED) {
    it(`accepts ${label(value)}`, () => {
      expect(isPagesBasePath(value)).toBe(true);
    });
  }

  it("is a stateless pattern (no global or sticky flag)", () => {
    expect(BASE_PATH_SHAPE.flags).toBe("");
    expect(isPagesBasePath("/a")).toBe(true);
    expect(isPagesBasePath("/a")).toBe(true);
  });
});

describe("pagesBasePath", () => {
  it("uses the fallback only when the value is unset", () => {
    expect(pagesBasePath(undefined, FALLBACK)).toBe(FALLBACK);
    expect(pagesBasePath("/other", FALLBACK)).toBe("/other");
  });

  it('keeps "" as a root site instead of falling back', () => {
    expect(pagesBasePath("", FALLBACK)).toBe("");
  });

  for (const value of REJECTED) {
    it(`throws for ${label(value)}`, () => {
      expect(() => pagesBasePath(value, FALLBACK)).toThrow(/^NEXT_BASE_PATH must be/);
    });
  }

  it("validates the fallback too", () => {
    expect(() => pagesBasePath(undefined, "/a/")).toThrow(/^NEXT_BASE_PATH must be/);
  });

  it("escapes control and bidi characters in the error message", () => {
    const value = `/a${RLO}b${NUL}`;
    expect(() => pagesBasePath(value, FALLBACK)).toThrow('got "/a\\u202eb\\u0000"');
    expect(() => pagesBasePath(value, FALLBACK)).not.toThrow(NON_PRINTABLE_ASCII);
  });
});
