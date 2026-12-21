/**
 * SYNTHETIC test data, hand-authored for M1-02T. Not a game export, and
 * never the only evidence for a wire-format claim
 * (`packages/gse-core/fixtures/README.md`, consent `synthetic`).
 *
 * Every byte is written from RFC 8949 §3 (initial byte = major type << 5 |
 * additional info; info 24/25/26/27 = 1/2/4/8-byte big-endian argument) and
 * derived line by line in the comments. The shapes follow
 * `docs/GSE_FORMAT.md` §2.2–2.3. No byte comes from a CBOR library, and none
 * is copied from GSE.
 *
 * For reference only, not reproduced: GSE's own delta fixtures
 * (`spec/seqdelta_cbor_fixtures.lua` in TimothyLuke/GSE-Advanced-Macro-Compiler
 * at 942d1377059e0fc1b6f5e331975cadd1b300163d) are produced by its Node encoder
 * (`api/src/lib/cbor.js`), not by the WoW client, and so use major-3 text
 * strings where `SerializeCBOR` emits major-2 byte strings. The GSE repository
 * is All Rights Reserved (`docs/DATA_SOURCES.md`).
 *
 * `hex` is the input. `reencoded` is what `encodeCbor(decodeCbor(hex))` must
 * produce: every string as major 2, every number in preferred form, keys in
 * input order. When `reencoded` is absent the input is already in that form
 * and must come back byte for byte.
 */
import type { CborKey, CborValue } from "../../src/codec/cbor";

const m = (...entries: [CborKey, CborValue][]) => new Map<CborKey, CborValue>(entries);

export interface SyntheticCborPayload {
  name: string;
  /** What structural case this payload stands for. */
  covers: string;
  hex: string;
  expected: CborValue;
  reencoded?: string;
}

export const SYNTHETIC_CBOR_PAYLOADS: SyntheticCborPayload[] = [
  {
    name: "text_and_byte_strings",
    covers: "major-3 and major-2 strings side by side, UTF-8, empty string",
    hex: [
      "a3", // map(3): 0xa0 | 3
      "65 4c 61 62 65 6c", // text(5) "Label": 0x60 | 5
      "44 46 69 72 65", // bytes(4) "Fire": 0x40 | 4
      "45 4e 6f 74 65 73", // bytes(5) "Notes"
      "63 e6 b0 b4", // text(3) "水": U+6C34 → UTF-8 e6 b0 b4
      "46 41 75 74 68 6f 72", // bytes(6) "Author"
      "60", // text(0) ""
    ].join(" "),
    expected: m(["Label", "Fire"], ["Notes", "水"], ["Author", ""]),
    reencoded: [
      "a3",
      "45 4c 61 62 65 6c", // text(5) → bytes(5): 0x65 → 0x45
      "44 46 69 72 65",
      "45 4e 6f 74 65 73",
      "43 e6 b0 b4", // text(3) → bytes(3): 0x63 → 0x43
      "46 41 75 74 68 6f 72",
      "40", // text(0) → bytes(0): 0x60 → 0x40
    ].join(" "),
  },
  {
    name: "sparse_versions",
    covers: "sparse integer-keyed map {1, 3} with major-0 keys, empty arrays",
    hex: [
      "a2", // map(2)
      "48 56 65 72 73 69 6f 6e 73", // bytes(8) "Versions"
      "a2", // map(2)
      "01", // uint 1: 0x00 | 1
      "a1 47 41 63 74 69 6f 6e 73 80", // map(1) bytes(7) "Actions" array(0): 0x80
      "03", // uint 3: key 2 is absent
      "a1 47 41 63 74 69 6f 6e 73 80", // map(1) bytes(7) "Actions" array(0)
      "47 44 65 66 61 75 6c 74 03", // bytes(7) "Default" uint 3
    ].join(" "),
    expected: m(["Versions", m([1, m(["Actions", []])], [3, m(["Actions", []])])], ["Default", 3]),
  },
  {
    name: "gapless_versions_map",
    covers: "integer-keyed map {1, 2} that must stay a map, text strings throughout",
    hex: [
      "a1", // map(1)
      "68 56 65 72 73 69 6f 6e 73", // text(8) "Versions": 0x60 | 8
      "a2", // map(2), not array(2)
      "01 a1 65 4c 61 62 65 6c 62 53 54", // uint 1: map(1) text(5) "Label" text(2) "ST"
      "02 a1 65 4c 61 62 65 6c 63 41 6f 45", // uint 2: map(1) text(5) "Label" text(3) "AoE"
    ].join(" "),
    expected: m(["Versions", m([1, m(["Label", "ST"])], [2, m(["Label", "AoE"])])]),
    reencoded: [
      "a1",
      "48 56 65 72 73 69 6f 6e 73", // 0x68 → 0x48
      "a2",
      "01 a1 45 4c 61 62 65 6c 42 53 54", // 0x65 → 0x45, 0x62 → 0x42
      "02 a1 45 4c 61 62 65 6c 43 41 6f 45", // 0x65 → 0x45, 0x63 → 0x43
    ].join(" "),
  },
  {
    name: "loop_block",
    covers: "Loop-shaped map: integer children interleaved with string config keys, wire order",
    hex: [
      "a5", // map(5)
      "44 54 79 70 65 44 4c 6f 6f 70", // bytes(4) "Type" bytes(4) "Loop"
      "01", // uint 1: first child
      "a3", // map(3)
      "44 54 79 70 65 46 41 63 74 69 6f 6e", // "Type" bytes(6) "Action"
      "44 74 79 70 65 45 6d 61 63 72 6f", // "type" bytes(5) "macro" (lower-case key)
      "45 6d 61 63 72 6f 4b 2f 63 61 73 74 20 33 34 30 32 36", // "macro" bytes(11) "/cast 34026": 0x40 | 11
      "4c 53 74 65 70 46 75 6e 63 74 69 6f 6e", // bytes(12) "StepFunction": 0x40 | 12
      "48 50 72 69 6f 72 69 74 79", // bytes(8) "Priority"
      "02", // uint 2: second child
      "a3", // map(3)
      "44 54 79 70 65 46 41 63 74 69 6f 6e", // "Type" "Action"
      "44 74 79 70 65 45 73 70 65 6c 6c", // "type" bytes(5) "spell"
      "45 73 70 65 6c 6c 19 84 ea", // "spell" uint16 0x84ea = 34026: 0x19 = 0x00 | 25
      "46 52 65 70 65 61 74 41 33", // bytes(6) "Repeat" bytes(1) "3"
    ].join(" "),
    expected: m(
      ["Type", "Loop"],
      [1, m(["Type", "Action"], ["type", "macro"], ["macro", "/cast 34026"])],
      ["StepFunction", "Priority"],
      [2, m(["Type", "Action"], ["type", "spell"], ["spell", 34026])],
      ["Repeat", "3"],
    ),
  },
  {
    name: "if_block_nested",
    covers: "If block whose true branch holds a nested If; branches are arrays under keys 1 and 2",
    hex: [
      "a4", // map(4)
      "64 54 79 70 65 62 49 66", // text(4) "Type" text(2) "If"
      "68 56 61 72 69 61 62 6c 65", // text(8) "Variable"
      "6b 3d 47 53 45 2e 56 2e 53 54 28 29", // text(11) "=GSE.V.ST()": 0x60 | 11
      "01 81", // uint 1 (true branch): array(1)
      "a4", // map(4): the nested If
      "64 54 79 70 65 62 49 66", // text(4) "Type" text(2) "If"
      "68 56 61 72 69 61 62 6c 65", // text(8) "Variable"
      "6d 3d 47 53 45 2e 56 2e 42 6f 73 73 28 29", // text(13) "=GSE.V.Boss()": 0x60 | 13
      "01 81 a2", // uint 1: array(1) map(2)
      "64 54 79 70 65 66 41 63 74 69 6f 6e", // text(4) "Type" text(6) "Action"
      "65 6d 61 63 72 6f 67 2f 63 61 73 74 20 31", // text(5) "macro" text(7) "/cast 1"
      "02 81 a2", // uint 2: array(1) map(2)
      "64 54 79 70 65 66 41 63 74 69 6f 6e", // "Type" "Action"
      "65 6d 61 63 72 6f 67 2f 63 61 73 74 20 32", // "macro" "/cast 2"
      "02 81 a2", // uint 2 (false branch of the outer If): array(1) map(2)
      "64 54 79 70 65 66 41 63 74 69 6f 6e", // "Type" "Action"
      "65 6d 61 63 72 6f 67 2f 63 61 73 74 20 33", // "macro" "/cast 3"
    ].join(" "),
    expected: m(
      ["Type", "If"],
      ["Variable", "=GSE.V.ST()"],
      [
        1,
        [
          m(
            ["Type", "If"],
            ["Variable", "=GSE.V.Boss()"],
            [1, [m(["Type", "Action"], ["macro", "/cast 1"])]],
            [2, [m(["Type", "Action"], ["macro", "/cast 2"])]],
          ),
        ],
      ],
      [2, [m(["Type", "Action"], ["macro", "/cast 3"])]],
    ),
    reencoded: [
      "a4",
      "44 54 79 70 65 42 49 66", // 0x64 → 0x44, 0x62 → 0x42
      "48 56 61 72 69 61 62 6c 65", // 0x68 → 0x48
      "4b 3d 47 53 45 2e 56 2e 53 54 28 29", // 0x6b → 0x4b
      "01 81",
      "a4",
      "44 54 79 70 65 42 49 66",
      "48 56 61 72 69 61 62 6c 65",
      "4d 3d 47 53 45 2e 56 2e 42 6f 73 73 28 29", // 0x6d → 0x4d
      "01 81 a2",
      "44 54 79 70 65 46 41 63 74 69 6f 6e", // 0x66 → 0x46
      "45 6d 61 63 72 6f 47 2f 63 61 73 74 20 31", // 0x65 → 0x45, 0x67 → 0x47
      "02 81 a2",
      "44 54 79 70 65 46 41 63 74 69 6f 6e",
      "45 6d 61 63 72 6f 47 2f 63 61 73 74 20 32",
      "02 81 a2",
      "44 54 79 70 65 46 41 63 74 69 6f 6e",
      "45 6d 61 63 72 6f 47 2f 63 61 73 74 20 33",
    ].join(" "),
  },
  {
    name: "negative_integers",
    covers: "major-1 negative integers at every argument width, and a negative map key",
    hex: [
      "a8", // map(8)
      "41 61 20", // bytes(1) "a": -1 = major 1, argument 0: 0x20
      "41 62 37", // "b": -24 = argument 23: 0x20 | 23
      "41 63 38 18", // "c": -25 = argument 24, one byte: 0x38
      "41 64 38 ff", // "d": -256 = argument 255
      "41 65 39 01 00", // "e": -257 = argument 256, two bytes: 0x39
      "41 66 3a 00 01 00 00", // "f": -65537 = argument 65536, four bytes: 0x3a
      "41 67 3b 00 00 00 01 00 00 00 00", // "g": -4294967297 = argument 2^32, eight bytes: 0x3b
      "20 41 6b", // key -1 (major 1): bytes(1) "k"
    ].join(" "),
    expected: m(
      ["a", -1],
      ["b", -24],
      ["c", -25],
      ["d", -256],
      ["e", -257],
      ["f", -65537],
      ["g", -4294967297],
      [-1, "k"],
    ),
  },
  {
    name: "floats",
    covers: "float16/32/64 decode, non-preferred widths re-emitted shortest, ±Infinity, NaN",
    hex: [
      "88", // array(8)
      "fb 3f f8 00 00 00 00 00 00", // float64 1.5 (non-preferred): 0xfb = 0xe0 | 27
      "fb c0 10 66 66 66 66 66 66", // float64 -4.1 (needs 64 bits)
      "fa 47 c3 50 40", // float32 100000.5: exponent 16 + 127 = 0x8f, mantissa 0x435040
      "f9 00 01", // float16 subnormal 1 × 2^-24
      "f9 7c 00", // float16 +Infinity
      "fa ff 80 00 00", // float32 -Infinity (non-preferred)
      "f9 7e 00", // float16 NaN
      "fb 40 00 00 00 00 00 00 00", // float64 2.0: a JS number 2, so it re-emits as uint 2
    ].join(" "),
    expected: [1.5, -4.1, 100000.5, 2 ** -24, Infinity, -Infinity, NaN, 2],
    reencoded: [
      "88",
      "f9 3e 00", // 1.5 fits float16: sign 0, exponent 15 = 01111, mantissa 1000000000
      "fb c0 10 66 66 66 66 66 66",
      "fa 47 c3 50 40", // 100000.5 does not fit float16 (max 65504)
      "f9 00 01",
      "f9 7c 00",
      "f9 fc 00", // -Infinity shortest: float16
      "f9 7e 00",
      "02", // integer 2: preferred serialization of an integral number
    ].join(" "),
  },
  {
    name: "version_shape",
    covers: "Version-shaped map: Actions array of blocks, booleans, mixed text/byte keys",
    hex: [
      "a3", // map(3)
      "47 41 63 74 69 6f 6e 73", // bytes(7) "Actions"
      "82", // array(2)
      "a2 44 54 79 70 65 45 50 61 75 73 65", // map(2) "Type" bytes(5) "Pause"
      "46 43 6c 69 63 6b 73 08", // bytes(6) "Clicks" uint 8
      "a4 44 54 79 70 65 46 41 63 74 69 6f 6e", // map(4) "Type" "Action"
      "44 74 79 70 65 45 6d 61 63 72 6f", // "type" "macro"
      "45 6d 61 63 72 6f 4c 2f 73 74 61 72 74 61 74 74 61 63 6b", // "macro" bytes(12) "/startattack"
      "68 44 69 73 61 62 6c 65 64 f5", // text(8) "Disabled" true: 0xf5 = 0xe0 | 21
      "70 49 6e 62 75 69 6c 74 56 61 72 69 61 62 6c 65 73", // text(16) "InbuiltVariables": 0x60 | 16
      "a1 66 43 6f 6d 62 61 74 f4", // map(1) text(6) "Combat" false: 0xf4
      "45 4c 61 62 65 6c 47 44 65 66 61 75 6c 74", // bytes(5) "Label" bytes(7) "Default"
    ].join(" "),
    expected: m(
      [
        "Actions",
        [
          m(["Type", "Pause"], ["Clicks", 8]),
          m(["Type", "Action"], ["type", "macro"], ["macro", "/startattack"], ["Disabled", true]),
        ],
      ],
      ["InbuiltVariables", m(["Combat", false])],
      ["Label", "Default"],
    ),
    reencoded: [
      "a3",
      "47 41 63 74 69 6f 6e 73",
      "82",
      "a2 44 54 79 70 65 45 50 61 75 73 65",
      "46 43 6c 69 63 6b 73 08",
      "a4 44 54 79 70 65 46 41 63 74 69 6f 6e",
      "44 74 79 70 65 45 6d 61 63 72 6f",
      "45 6d 61 63 72 6f 4c 2f 73 74 61 72 74 61 74 74 61 63 6b",
      "48 44 69 73 61 62 6c 65 64 f5", // 0x68 → 0x48
      "50 49 6e 62 75 69 6c 74 56 61 72 69 61 62 6c 65 73", // 0x70 → 0x50
      "a1 46 43 6f 6d 62 61 74 f4", // 0x66 → 0x46
      "45 4c 61 62 65 6c 47 44 65 66 61 75 6c 74",
    ].join(" "),
  },
  {
    name: "integer_widths",
    covers: "major-0 integers at 1/2/4/8-byte widths, non-preferred arguments re-emitted shortest",
    hex: [
      "a7", // map(7)
      "64 49 63 6f 6e 19 03 e7", // text(4) "Icon": uint16 0x03e7 = 999
      "65 73 70 65 6c 6c 19 84 ea", // text(5) "spell": uint16 0x84ea = 34026
      "6a 47 53 45 56 65 72 73 69 6f 6e 19 0c ee", // text(10) "GSEVersion": uint16 0x0cee = 3310
      "65 53 74 61 6d 70 1a 01 35 28 31", // text(5) "Stamp": uint32 0x01352831 = 309 × 65536 + 10289 = 20260913
      "63 42 69 67 1b 00 00 00 01 00 00 00 00", // text(3) "Big": uint64 2^32
      "67 44 65 66 61 75 6c 74 18 01", // text(7) "Default": 1 with a non-preferred one-byte argument
      "64 5a 65 72 6f 1a 00 00 00 00", // text(4) "Zero": 0 with a non-preferred four-byte argument
    ].join(" "),
    expected: m(
      ["Icon", 999],
      ["spell", 34026],
      ["GSEVersion", 3310],
      ["Stamp", 20260913],
      ["Big", 4294967296],
      ["Default", 1],
      ["Zero", 0],
    ),
    reencoded: [
      "a7",
      "44 49 63 6f 6e 19 03 e7", // 0x64 → 0x44
      "45 73 70 65 6c 6c 19 84 ea", // 0x65 → 0x45
      "4a 47 53 45 56 65 72 73 69 6f 6e 19 0c ee", // 0x6a → 0x4a
      "45 53 74 61 6d 70 1a 01 35 28 31",
      "43 42 69 67 1b 00 00 00 01 00 00 00 00", // 0x63 → 0x43
      "47 44 65 66 61 75 6c 74 01", // 18 01 → 01
      "44 5a 65 72 6f 00", // 1a 00 00 00 00 → 00
    ].join(" "),
  },
  {
    name: "collection_nesting",
    covers:
      "deep nesting: Versions keyed from 2, a Loop with sparse children {1, 3} inside Actions",
    hex: [
      "a1", // map(1)
      "49 53 65 71 75 65 6e 63 65 73", // bytes(9) "Sequences"
      "a1 44 4d 79 53 54", // map(1) bytes(4) "MyST"
      "a2", // map(2)
      "48 4d 65 74 61 44 61 74 61", // bytes(8) "MetaData"
      "a2 46 53 70 65 63 49 44 00", // map(2) bytes(6) "SpecID" uint 0
      "44 4e 61 6d 65 44 4d 79 53 54", // bytes(4) "Name" bytes(4) "MyST"
      "48 56 65 72 73 69 6f 6e 73", // bytes(8) "Versions"
      "a1 02", // map(1), key uint 2 (no key 1)
      "a1 47 41 63 74 69 6f 6e 73 81", // map(1) "Actions" array(1)
      "a3 44 54 79 70 65 44 4c 6f 6f 70", // map(3) "Type" "Loop"
      "01 a2 44 54 79 70 65 45 45 6d 62 65 64", // uint 1: map(2) "Type" bytes(5) "Embed"
      "68 53 65 71 75 65 6e 63 65 46 4f 70 65 6e 65 72", // text(8) "Sequence" bytes(6) "Opener"
      "03 a2 44 54 79 70 65 46 41 63 74 69 6f 6e", // uint 3 (no key 2): map(2) "Type" "Action"
      "45 6d 61 63 72 6f 47 2f 63 61 73 74 20 33", // "macro" bytes(7) "/cast 3"
    ].join(" "),
    expected: m([
      "Sequences",
      m([
        "MyST",
        m(
          ["MetaData", m(["SpecID", 0], ["Name", "MyST"])],
          [
            "Versions",
            m([
              2,
              m([
                "Actions",
                [
                  m(
                    ["Type", "Loop"],
                    [1, m(["Type", "Embed"], ["Sequence", "Opener"])],
                    [3, m(["Type", "Action"], ["macro", "/cast 3"])],
                  ),
                ],
              ]),
            ]),
          ],
        ),
      ]),
    ]),
    reencoded: [
      "a1",
      "49 53 65 71 75 65 6e 63 65 73",
      "a1 44 4d 79 53 54",
      "a2",
      "48 4d 65 74 61 44 61 74 61",
      "a2 46 53 70 65 63 49 44 00",
      "44 4e 61 6d 65 44 4d 79 53 54",
      "48 56 65 72 73 69 6f 6e 73",
      "a1 02",
      "a1 47 41 63 74 69 6f 6e 73 81",
      "a3 44 54 79 70 65 44 4c 6f 6f 70",
      "01 a2 44 54 79 70 65 45 45 6d 62 65 64",
      "48 53 65 71 75 65 6e 63 65 46 4f 70 65 6e 65 72", // 0x68 → 0x48
      "03 a2 44 54 79 70 65 46 41 63 74 69 6f 6e",
      "45 6d 61 63 72 6f 47 2f 63 61 73 74 20 33",
    ].join(" "),
  },
];
