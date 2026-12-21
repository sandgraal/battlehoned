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
  "banner-addons.webp": "73d7a8981608bba0cd604c3a463dd72ba8ee081220f56bcbbd169a16b1ae56f8",
  "banner-backups.webp": "2dae9b68d108d2b9760a2f5d606cec4cbb49232b2d85a672b7b44f7df5c57b8b",
  "banner-crew.webp": "75beef9abab0d4ae8a302d75cc7d3379cf10a17032a8eae3b8e9d158af393367",
  "banner-readiness.webp": "ffb80c6ffca57ac15682f16309a83a64176b0d749604769cbeffdc3101d68aa4",
  "banner-search.webp": "e2bcf6b62d32e3c61f9b8c7415ace9fab1e72bfc58d65bbd8031108f4915b1c0",
  "banner-simulation.webp": "92fcdcbcdb65a0566cc80567e6a8e30bea1cc3c7a6429005f02d4ac338ece2ad",
  "banner-talents.webp": "5f7de60417ec574ed455271df07a750ccae1c51b47d5a988125701b52017fb5e",
  "banner-timeline.webp": "cadad6246f8e20e52def70f1aeb51cde62a1940e49923949b67a8d907f6f3c57",
  "emblem.webp": "e49bad05232c9b24265db8515d7144e9490ef610b65d4d6c59d440af965a324e",
  "empty-addons.webp": "8312fa12a04350a19de3d46bb6d453f96d8beed66cb30c432e968dc6c724f706",
  "empty-characters.webp": "fd0cbc0dc57906fccb7a939c2103b3147ac6e2bc4682f29530d5848b2a941fcb",
  "empty-crew.webp": "11697c7ec7af22dc89c42b6ba9c14724c452408effb0c5dcedcac900e82f16f0",
  "empty-gear.webp": "1b2bed93df8cef6f87cf2417cc366a609519a71f2bffce3a78cd8baba32c7cf0",
  "empty-matches.webp": "0a93c45aba5816e1f2fe1890cfc4a4da35cd365645f27678ecf4dbb62522ee00",
  "empty-offline.webp": "dabe1027b7a5975a54f84d3e985acc0df978b0390a7ba1eaf3f27b4e8544e236",
  "empty-timeline.webp": "2e39ab99c95ed62a3e4eb4ebf8a6f45cc058aa7e2b4841a11aa5ac2550e7b0e8",
  "error-404.webp": "0012e28d624ec16ef6797005202cd3698c42746dec89aee18aef4f85785735f7",
  "goal-dungeon.webp": "6932511ec4a17920d69ac027157be24386858d803a31e25dfd544e67ff57a502",
  "goal-pvp.webp": "989d3e91ecc651a09e3c09171e9febf5cd6d09f935eae8d4df23fd0ae809f039",
  "goal-raid.webp": "61a9fec2569ea99b6d49ed4f781013b48ef78180d19fd7408838ae9fc8850346",
  "goal-solo.webp": "9fbaa9dc24dd77a4ed600e5979668c30f63a00df81fdccf31efde23afb1c8580",
  "icon-addons.webp": "f4b2c5aa2fc0949f1e1b17b4696c2e4e62a7631355a82f629a927c814d1e6354",
  "icon-backups.webp": "fafd4f44622afddc30a1d9677f3511236cdcb7d8fc14f1a5d2e40e79dce621ce",
  "icon-character.webp": "71e10e70126f8c9431ee3a6a9f5acc62871212461a807ff34adf4adadba84698",
  "icon-crew.webp": "e9e5e77a5aa2318c16190c927e7dec9b8ec058cbd608bcd38db64dc897f30bc1",
  "icon-gear.webp": "c5723da0e963b0d50d54f1fcab816e5b1a36bd6d73e618dc084d51212fdecab6",
  "icon-binds.webp": "927d87b58135de5a5b957239f828d22afd23a974851f38e4214005607a08cb64",
  "icon-live.webp": "3a9206ea0900d0b063a5cbf0222d161312b41bab4b966f0b0798ee15b6a14abd",
  "icon-opponents.webp": "321ca299361e4071290adf9eebd0691a923ce0f9238d1efc2245862decf28cae",
  "icon-practice.webp": "d5ee097b3e1db1def740fe56ab2b2cfe97cd17b1fd47c2b60f49abb8d7723dc9",
  "icon-privacy.webp": "e06c2ab9ab5b631b3ac70b6dc80a42e149698da45140b0536c36c18b0efc1810",
  "icon-readiness.webp": "1bad4e9af7275e75925adabb9fe68e6f42f686ec9ed8618b43196790f3e7ae98",
  "icon-search.webp": "30e73f724cd596c6d154ba93fd28b137b32637e5aa785cb5d5e9cdcbe96c2434",
  "icon-setup.webp": "ce7e649b50ef2f28320e611d4caddfd17f581140cd59e914b4d9e08bc72650c0",
  "icon-simulation.webp": "4c4264202ff474d21bc808dc92538db51dfc1d34b84b077d45f8152e66ee7ecf",
  "icon-spells.webp": "42ad99216585c47d8265ac1f26cee9f54cb597b178af03e7b57256eedac6685e",
  "icon-talents.webp": "120119c710bbce0d8132e10480048676a31c61ebb5bfd9fcebe744cdf3340e58",
  "icon-timeline.webp": "7d1534548f8e2512db78df41dce45bf3cff5286cb71acc0a0659249b35c77fb2",
  "status-good.webp": "1a831689188ab51e69f0ef262ff6e7828db9d275eeca79cb6dd1347e2dc77105",
  "status-problem.webp": "916ec31a247428e7532fd142e3810f9c66f0d6a22292dd51f38233ad832d7133",
  "status-warning.webp": "a1aed932dfccee9b07750f13d22fbfa2c190fa2a00df6071530e8015b992d662",
};

/** The sliced icons keep their tile's clear corners. */
const WITH_ALPHA = new Set([
  "icon-addons.webp",
  "icon-backups.webp",
  "icon-character.webp",
  "icon-crew.webp",
  "icon-gear.webp",
  "icon-binds.webp",
  "icon-live.webp",
  "icon-opponents.webp",
  "icon-practice.webp",
  "icon-readiness.webp",
  "icon-search.webp",
  "icon-simulation.webp",
  "icon-spells.webp",
  "icon-talents.webp",
  "icon-timeline.webp",
]);

const PUBLIC = new URL("../../public/", import.meta.url);
/** SHA-256 of each font file and licence text, as ADR-0035 pins them (`scripts/check_fonts.py`). */
const FONTS: Record<string, string> = {
  "ibm-plex-mono-400-latin.woff2": "08949f728dc52d528e69b1667d15c89a5686a4ee9a296ff90983985f99c380f7",
  "ibm-plex-mono-400-latin-ext.woff2": "6bc0f226a5b7884a8170e3f62c63d7675609d4631bdc5931b5cdab81821f00eb",
  "ibm-plex-mono-500-latin.woff2": "01d285447409c8a588692162439a038b8cbd7871309ee20267b0d2d91c6e8e22",
  "ibm-plex-mono-500-latin-ext.woff2": "6bb06407c97584b0867a959e05e8874693bfeb8c317de190811c51598f2d99ea",
  "inter-latin.woff2": "c940764593d0fe5d596be327ca7558855e018039fb78509aa21921fd3644c3e4",
  "inter-latin-ext.woff2": "a28eb6d3ccb534ae0c94ca999371df024aab60b08c3c8a5720ee9e32fa0faaa2",
  "sora-latin.woff2": "3902474d3ece89c8580d5ef3325cf58753e6e45a86f9957b4dacc4fce2e7fde1",
  "sora-latin-ext.woff2": "8d9b4a4136bf8cf8b00c65978e7801c372d14ed901fa387cc7352a40b96cd006",
  "OFL-IBMPlexMono.txt": "7e6b2818edbd8f6a01ae80641cc8f16a51080d08fb4e532be3a0b6f74adb07da",
  "OFL-Inter.txt": "5b9321a4298cfeb6b34354164a1c3afc3db114569984c502b9b35d988fd58c57",
  "OFL-Sora.txt": "ba0b9729c9428ba79a0459ab8ec575791b51509dbec213e383d0316d37fec299",
};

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
    expect(chunks(data)).toEqual(WITH_ALPHA.has(name) ? ["VP8X", "ALPH", "VP8 "] : ["VP8 "]);
  });
});

describe("the site's mark and share picture", () => {
  it.each([
    ["icon.png", "3541ad67da38aa35ad7da38d3f8c1986e6cb12c34f525f5dcd6fc04bb2a44214"],
    ["opengraph-image.jpg", "469bc9da33bce4df0d034fda72a1c14980806039c1075c93b53db8f9c6fe7637"],
  ])("%s is as made, small, and carries no metadata", (name, digest) => {
    const data = readFileSync(new URL(`../../src/app/${name}`, import.meta.url));
    expect(createHash("sha256").update(data).digest("hex")).toBe(digest);
    expect(data.length).toBeLessThan(200 * 1024);
    // PNG text and EXIF chunks, and the JPEG EXIF segment.
    expect(data.toString("latin1")).not.toMatch(/tEXt|iTXt|eXIf|Exif\0|ns\.adobe\.com/);
  });
});

describe("the site's fonts", () => {
  it("are the eight pinned files, with their three licences, as pinned", () => {
    expect(Object.keys(FONTS).filter((n) => n.endsWith(".woff2"))).toHaveLength(8);
    expect(Object.keys(FONTS).filter((n) => n.startsWith("OFL-"))).toHaveLength(3);
    expect(readdirSync(new URL("fonts/", PUBLIC)).sort()).toEqual(["README.md", ...Object.keys(FONTS)].sort());
    for (const [name, digest] of Object.entries(FONTS)) {
      const here = readFileSync(new URL(`fonts/${name}`, PUBLIC));
      expect(createHash("sha256").update(here).digest("hex"), name).toBe(digest);
    }
  });
});
