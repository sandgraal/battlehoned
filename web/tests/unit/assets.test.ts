import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// The only binary files the site serves, held to their bytes. The pictures are
// the owner's own (public/art/README.md); the fonts are the eight of
// ADR-0035, byte for byte the local tool's (public/fonts/README.md).
const ART = {
  "dragon-keep.webp": "75b80b69deb2a100f8a7954b7a874c45051df95cd929771512dd106e81346007",
  "rune-gateway.webp": "369c536b57900c1a22f7c27b1f95b542556e3429885791f540125a50248adfee",
  "frozen-fortresses.webp": "c12c302cb16886c65d46c660f1f01053faab65207af3fe19dfa883338917b637",
  "cliff-citadel.webp": "f5ff1f1c4b67fc47a1adc4566c09589f3e3a855d07a691efbce8b6a8ee8c17c5",
};

const PUBLIC = new URL("../../public/", import.meta.url);
const LAB_FONTS = new URL("../../../lab/core/src/wowlab_core/ui/templates/fonts/", import.meta.url);

/** The chunk types of a WebP file: EXIF and XMP would be their own chunks. */
function chunks(data: Buffer): string[] {
  const found: string[] = [];
  for (let i = 12; i < data.length; ) {
    found.push(data.toString("latin1", i, i + 4));
    const size = data.readUInt32LE(i + 4);
    i += 8 + size + (size % 2);
  }
  return found;
}

describe("the site's pictures", () => {
  it("are the four and their README, nothing else", () => {
    expect(readdirSync(new URL("art/", PUBLIC)).sort()).toEqual(["README.md", ...Object.keys(ART)].sort());
  });

  it.each(Object.entries(ART))("%s is as made, small, and carries no metadata", (name, digest) => {
    const data = readFileSync(new URL(`art/${name}`, PUBLIC));
    expect(createHash("sha256").update(data).digest("hex")).toBe(digest);
    expect(data.length).toBeLessThan(400 * 1024);
    expect(chunks(data)).toEqual(["VP8 "]);
  });
});

describe("the site's fonts", () => {
  it("are the local tool's eight files, with their three licences", () => {
    const fonts = readdirSync(LAB_FONTS).filter((n) => !n.startsWith("."));
    expect(fonts.filter((n) => n.endsWith(".woff2"))).toHaveLength(8);
    expect(fonts.filter((n) => n.startsWith("OFL-"))).toHaveLength(3);
    expect(readdirSync(new URL("fonts/", PUBLIC)).sort()).toEqual(["README.md", ...fonts].sort());
    for (const name of fonts) {
      const here = readFileSync(new URL(`fonts/${name}`, PUBLIC));
      expect(here.equals(readFileSync(new URL(name, LAB_FONTS))), name).toBe(true);
    }
  });
});
