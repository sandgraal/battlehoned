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
  "throne-room.webp": "eb3db2b7ad4c3ae4113d61edefcfdb85b025d0b74912b2e08bc153158d1bb7fc",
  "rune-hall.webp": "445e68a93794ec12b0797afe970ff2366f596b5f35e130f5d2c2f69909cf151c",
  "class-warrior.webp": "f2ad0452064ceba046f8339e177f4dcee81b3f69db753116900c14bc9a01cc07",
  "class-paladin.webp": "56daf9c5bcfa90ba7c30a51284e67633a533fae2376811f3856080bded23daca",
  "class-hunter.webp": "f99be142946b68a908c48ba059be4015bdf8f5b7ee31338e8cc3e439525faf88",
  "class-rogue.webp": "993e38a24a77483b45e1b859e5a5de836f1344881b51e876e2dc34a7f2134fee",
  "class-priest.webp": "b40544154435e19f476f1e152cccfedd86c50280642ede6a550200c872f1e8df",
  "class-shaman.webp": "58d7dbbe1245b52c4ac628b056c8e563e00114fcda187592c5e4797df60be43b",
  "class-mage.webp": "adf9e1033cf6237ec718f89da1c67596bd6f5bef6a97bb3d84797b72ab4f34e1",
  "class-warlock.webp": "77f87d9f3cd8083a8178308b5d009f0611b534e751ddc02520f16d96fe41fb15",
  "class-druid.webp": "63822bd79295c21c9923ead1896aff350da2455fc5d7cdf7144db655351a669e",
  "field-flag.webp": "e954d312839da379838289e0b4b49c77b0beee4ca859e781644c4e30f0161309",
  "field-flag-small.webp": "53fe74d5c65c956b7f08e3801042c703df1a14e611b4f13d407f84dd6f926086",
  "field-resources.webp": "9f420e63ec0ab527ce9dd5ef440ee67866deda244fc9a2897e22f61783ffe2cc",
  "field-resources-small.webp": "9de9acce20aa387a8a9803e662b0aaaf58c2582fcca780033b1dab136c05879b",
  "field-valley.webp": "348b444ec84f1c7576f9e1eb54b7d3f5588f036bc5800eceae15ddf04b73b5e5",
  "field-valley-small.webp": "f4fe1fc437fc9b5586399e39a36885c600593099800655c967eb04572f2d4ba9",
  "field-unknown.webp": "5fec71d27189e4b0632b30df8d305b28503a4720297bc1616caa39cd89f154ed",
  "field-unknown-small.webp": "616e599893b192e9a7542fcec53cdc51881445462bed79cdaf4fc266485c2630",
  "result-victory.webp": "0b3e285f54d97cecd26f24b737c25217f2cffd2696afa69d6be83be195427441",
  "result-defeat.webp": "8a3821ec52f10b138085073b9ab75b2ec2a767f8dbadb767d21a0ee165e4ff96",
  "result-draw.webp": "a0c6cb028a851bf896e35a1101188af78a60b6246455f6d64636b891604a07b1",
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
  it("are the listed pictures and their README, nothing else", () => {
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
