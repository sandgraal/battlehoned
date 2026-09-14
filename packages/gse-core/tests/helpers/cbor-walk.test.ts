import { describe, expect, it } from "vitest";

import { CborWalkError, walkCbor, writeCbor } from "./cbor-walk";

/**
 * Self-test for the graders' reference CBOR reader, against the vectors in
 * RFC 8949 Appendix A. These pass today on purpose: if the reader were wrong,
 * the byte-level graders in `codec-gse3.test.ts` would fail for the wrong
 * reason. This file grades the helper, not `@gse/core`.
 */
const hex = (s: string): Uint8Array => Uint8Array.from(Buffer.from(s, "hex"));

describe("reference CBOR writer (RFC 8949 Appendix A, preferred encoding)", () => {
  it.each([
    "00",
    "17",
    "1818",
    "1903e8",
    "1a000f4240",
    "1b000000e8d4a51000",
    "20",
    "3903e7",
    "4401020304",
    "6161",
    "8301820203820405",
    "a201020304",
    "a26161016162820203",
    "f4",
    "f5",
    "f6",
    "fb3ff199999999999a",
  ])("re-serialises %s byte for byte", (input) => {
    expect(Buffer.from(writeCbor(walkCbor(hex(input)))).toString("hex")).toBe(input);
  });
});

describe("reference CBOR reader (RFC 8949 Appendix A)", () => {
  it.each([
    ["00", { major: 0, value: 0 }],
    ["1818", { major: 0, value: 24 }],
    ["1903e8", { major: 0, value: 1000 }],
    ["1a000f4240", { major: 0, value: 1000000 }],
    ["1b000000e8d4a51000", { major: 0, value: 1000000000000 }],
    ["20", { major: 1, value: -1 }],
    ["3903e7", { major: 1, value: -1000 }],
    ["f4", { major: 7, value: false }],
    ["f5", { major: 7, value: true }],
    ["f6", { major: 7, value: null }],
    ["f93e00", { major: 7, value: 1.5 }],
    ["fa47c35000", { major: 7, value: 100000 }],
    ["fb3ff199999999999a", { major: 7, value: 1.1 }],
    ["6161", { major: 3, text: "a" }],
    ["80", { major: 4, items: [] }],
    ["a0", { major: 5, entries: [] }],
  ])("reads %s", (input, expected) => {
    expect(walkCbor(hex(input))).toEqual(expected);
  });

  it("reads a byte string and keeps its major type", () => {
    expect(walkCbor(hex("4401020304"))).toMatchObject({ major: 2 });
  });

  it("reads nested arrays and integer-keyed maps", () => {
    expect(walkCbor(hex("8301820203820405"))).toEqual({
      major: 4,
      items: [
        { major: 0, value: 1 },
        {
          major: 4,
          items: [
            { major: 0, value: 2 },
            { major: 0, value: 3 },
          ],
        },
        {
          major: 4,
          items: [
            { major: 0, value: 4 },
            { major: 0, value: 5 },
          ],
        },
      ],
    });
    expect(walkCbor(hex("a201020304"))).toEqual({
      major: 5,
      entries: [
        [
          { major: 0, value: 1 },
          { major: 0, value: 2 },
        ],
        [
          { major: 0, value: 3 },
          { major: 0, value: 4 },
        ],
      ],
    });
  });

  it.each([
    ["a tag", "c074323031332d30332d32315432303a30343a30305a"],
    ["an indefinite byte string", "5f42010243030405ff"],
    ["an indefinite array", "9f018202039f0405ffff"],
    ["trailing bytes", "0000"],
    ["a truncated item", "1903"],
  ])("rejects %s", (_label, input) => {
    expect(() => walkCbor(hex(input))).toThrow(CborWalkError);
  });
});
