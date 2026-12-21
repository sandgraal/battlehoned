import { describe, expect, it } from "vitest";

import { createZip, crc32 } from "./zip";
import { readStoredZip } from "./test-support";

const utf8 = new TextEncoder();

describe("crc32", () => {
  it("matches the standard check vector for '123456789'", () => {
    // The canonical CRC-32 (ISO-HDLC) check value.
    expect(crc32(utf8.encode("123456789")).toString(16)).toBe("cbf43926");
  });

  it("is 0 for empty input", () => {
    expect(crc32(new Uint8Array(0))).toBe(0);
  });
});

describe("createZip", () => {
  it("produces an archive a store-method reader can expand back to the inputs", () => {
    const files = [
      { path: "Pack/Pack.toc", bytes: utf8.encode("## Title: Pack\n") },
      { path: "Pack/Pack.lua", bytes: utf8.encode('print("hi")\n') },
    ];
    const zip = createZip(files);

    // Local-file-header signature and end-of-central-directory signature.
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    expect(zip[2]).toBe(0x03);
    expect(zip[3]).toBe(0x04);

    const read = readStoredZip(zip);
    expect(Object.keys(read).sort()).toEqual(["Pack/Pack.lua", "Pack/Pack.toc"]);
    expect(read["Pack/Pack.toc"]).toBe("## Title: Pack\n");
    expect(read["Pack/Pack.lua"]).toBe('print("hi")\n');
  });

  it("is deterministic — the same inputs produce identical bytes", () => {
    const files = [{ path: "A/A.lua", bytes: utf8.encode("x") }];
    expect(createZip(files)).toEqual(createZip(files));
  });

  it("refuses a duplicate path and a backslash path", () => {
    const dup = [
      { path: "a", bytes: utf8.encode("1") },
      { path: "a", bytes: utf8.encode("2") },
    ];
    expect(() => createZip(dup)).toThrow(/duplicate/);
    expect(() => createZip([{ path: "a\\b", bytes: utf8.encode("1") }])).toThrow(/invalid/);
  });
});
