// Probe from review of m27/08-model-viewer; reproduces checkGlb accepting
// references the browser's URL parser resolves to another host (backslashes,
// leading spaces, a tab inside the scheme). The viewer's URL modifier still
// maps them to the picked file, so nothing is requested today; checkGlb, the
// gate that is meant to refuse them, does not.
//   npx vitest run --config tests/review/vitest.config.ts

import { describe, expect, it } from "vitest";

import { checkGlb } from "@/components/model3d/files";

function glb(document: unknown): ArrayBuffer {
  const text = new TextEncoder().encode(JSON.stringify(document));
  const out = new ArrayBuffer(20 + text.length);
  const view = new DataView(out);
  [0x46546c67, 2, out.byteLength, text.length, 0x4e4f534a].forEach(
    (word, i) => {
      view.setUint32(i * 4, word, true);
    },
  );
  new Uint8Array(out, 20).set(text);
  return out;
}

const pngs = new Map([["x.png", null]]);
const BASE = "https://site.example/c/abc/model";

describe("checkGlb and the URL parser agree on what is outside", () => {
  it("positive control: a protocol-relative reference is refused", () => {
    expect(new URL("//evil.example/x.png", BASE).host).toBe("evil.example");
    expect(
      checkGlb(glb({ images: [{ uri: "//evil.example/x.png" }] }), pngs).ok,
    ).toBe(false);
  });

  it.each([
    "\\\\evil.example/x.png",
    "/\\evil.example/x.png",
    " //evil.example/x.png",
    "ht\ttps://evil.example/x.png",
  ])("refuses %j, which the browser resolves off-site", (uri) => {
    expect(new URL(uri, BASE).host).toBe("evil.example");
    expect(checkGlb(glb({ images: [{ uri }] }), pngs).ok).toBe(false);
  });
});
