/**
 * The 3D viewer's file handling (M27-08), and the promise that the viewer
 * has no way to send anything. Every input here is constructed.
 */

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { baseName, checkGlb, models, picked, readFacts } from "@/components/model3d/files";

function file(path: string, modified = 0): File {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const made = new File(["x"], name, { lastModified: modified });
  Object.defineProperty(made, "webkitRelativePath", { value: path.includes("/") ? path : "" });
  return made;
}

function glb(document: unknown): ArrayBuffer {
  const text = new TextEncoder().encode(typeof document === "string" ? document : JSON.stringify(document));
  const out = new ArrayBuffer(20 + text.length);
  const view = new DataView(out);
  [0x46546c67, 2, out.byteLength, text.length, 0x4e4f534a].forEach((word, i) => {
    view.setUint32(i * 4, word, true);
  });
  new Uint8Array(out, 20).set(text);
  return out;
}

describe("models", () => {
  it("pairs each .glb with its own folder's pictures and facts, newest first", () => {
    const found = models(
      picked([
        file("realm/Old.glb", 1),
        file("realm/Old.json"),
        file("realm/Old.body.png"),
        file("other/New.glb", 2),
        file("other/notes.txt"),
      ]),
    );
    expect(found.map((m) => [m.name, [...m.pngs.keys()], m.facts?.name ?? null])).toEqual([
      ["New", [], null],
      ["Old", ["Old.body.png"], "Old.json"],
    ]);
  });
});

describe("checkGlb", () => {
  const pngs = new Map([["A b.body.png", null]]);

  it("accepts pictures inside, data and picked files", () => {
    const images = [{ bufferView: 0 }, { uri: "data:image/png;base64,AA==" }, { uri: "x/A%20b.body.png" }];
    expect(checkGlb(glb({ images }), pngs)).toEqual({ ok: true });
  });

  it.each(["http://example.invalid/a.png", "//example.invalid/a.png", "file:///etc/passwd", "blob:nope", "/A%20b.body.png", "a\nb.png"])(
    "refuses %s",
    (uri) => {
      const result = checkGlb(glb({ images: [{ uri }] }), pngs);
      expect(result.ok ? "" : result.why).toContain("outside your files");
    },
  );

  it("names what is missing, buffers too", () => {
    const result = checkGlb(glb({ buffers: [{ uri: "model.bin" }] }), pngs);
    expect(result.ok ? "" : result.why).toContain("model.bin");
  });

  it("refuses other bytes, versions, lengths and descriptions", () => {
    expect(checkGlb(new ArrayBuffer(4), pngs).ok).toBe(false);
    expect(checkGlb(glb("{not json"), pngs).ok).toBe(false);
    const long = glb({});
    new DataView(long).setUint32(8, long.byteLength + 1, true);
    expect(checkGlb(long, pngs).ok).toBe(false);
    const old = glb({});
    new DataView(old).setUint32(4, 1, true);
    expect(checkGlb(old, pngs).ok).toBe(false);
  });

  it("keeps a name with a broken escape as it stands", () => {
    expect(baseName("a/%zz.png")).toBe("%zz.png");
  });
});

describe("readFacts", () => {
  const facts = { schema_version: 1, gear_drawn: true, gear_saved_ns: 1.76e18, likeness: "L", rest_pose: "R" };

  it("says the gear's date, or the stand-in instead", () => {
    expect(readFacts(JSON.stringify(facts))?.caveat).toContain("logout or /reload");
    expect(readFacts(JSON.stringify({ ...facts, stand_in: "S" }))).toEqual({ caveat: "S", lines: ["L", "R"] });
  });

  it("is null for anything else", () => {
    for (const text of ["", "[]", "null", JSON.stringify({ schema_version: 2 })]) expect(readFacts(text)).toBeNull();
  });
});

describe("the viewer sends and keeps nothing", () => {
  const sources = ["../../src/components/model3d"].flatMap((folder) => {
    const dir = fileURLToPath(new URL(`${folder}/`, import.meta.url));
    return readdirSync(dir)
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => [name, readFileSync(dir + name, "utf8")] as const);
  });

  it.each(sources)("%s has no fetch, upload or storage code", (_name, source) => {
    // The one dynamic import: the viewer and its library, fetched before any file is picked.
    expect(source.replaceAll('import("./viewer")', "")).not.toMatch(
      /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|<form|FormData|localStorage|sessionStorage|indexedDB|document\.cookie|\bimport\s*\(|use server|supabase/i,
    );
  });
});
