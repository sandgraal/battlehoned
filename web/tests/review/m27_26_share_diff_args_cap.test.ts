// Probe from review of m27/24-25-26-requests; reproduces share strings the
// page and /api/requests accept and queue, which the requests table's
// `octet_length(args::text) <= 196608` check then refuses: two long strings
// for `share diff`, or one long string made of line feeds (jsonb writes each
// as the two characters `\n`). The page then says "could not be queued ...
// try again" instead of "too long" (M27-26 acceptance: an over-long string
// is refused before it is queued).
//   npx vitest run --config tests/review/vitest.config.ts

import { describe, expect, it } from "vitest";

import { requestProblem, shareProblem } from "@/lib/requests";

/** The migration's args cap (20261215140000_requests.sql, `requests_args`). */
const ARGS_MAX_BYTES = 196608;

/** jsonb's text form of an all-ASCII args object: JSON, `", "` and `": "` spacing. */
function jsonbTextBytes(args: Record<string, unknown>): number {
  return JSON.stringify(args).replaceAll('":', '": ').replaceAll(",", ", ").length;
}

describe("share strings the database refuses after the page accepts them", () => {
  it("positive control: a short string pair is accepted and fits", () => {
    const args = { flavor: null, texts: ["abcdefgh", "ijklmnop"], config: false };
    expect(requestProblem("share diff", args)).toBeNull();
    expect(jsonbTextBytes(args)).toBeLessThanOrEqual(ARGS_MAX_BYTES);
  });

  it("two 100 000-character strings pass the page's check but not the table's", () => {
    const s = "a".repeat(100_000);
    expect(shareProblem(s)).toBeNull();
    const args = { flavor: null, texts: [s, s], config: false };
    expect(jsonbTextBytes(args)).toBeGreaterThan(ARGS_MAX_BYTES);
    // The page should refuse this before it is queued; it does not.
    expect(requestProblem("share diff", args)).not.toBeNull();
  });

  it("one 131072-character string of line feeds passes the page's check but not the table's", () => {
    const s = "a\n".repeat(65_536);
    expect(s.length).toBe(131_072);
    const args = { text: s };
    expect(jsonbTextBytes(args)).toBeGreaterThan(ARGS_MAX_BYTES);
    expect(requestProblem("share show", args)).not.toBeNull();
  });
});
