import { describe, expect, it } from "vitest";

import { decode, encode, MalformedExportError, validate, type Collection } from "../src/index";
import { cborOfExport, keyText, mapEntries, mapGet, type CborNode } from "./helpers/cbor-walk";
import {
  type FixtureRow,
  integerKeysOf,
  readFixture,
  readFixtureIndex,
  thrown,
} from "./helpers/gse3-inputs";
import { COMPANION, ELFYAU, OWNER_BUNDLE } from "./helpers/m1-12-collection-captures";

/**
 * Graders for decoding genuine GSE 3.3.33 collection envelopes whose empty
 * `Variables` / `Macros` / `Sequences` groups serialise as empty CBOR **arrays**
 * — ticket M1-12. The implementer flips each `it.fails(` to `it(` and each
 * `it.fails.each(` to `it.each(`; tests labelled "control" pass today and pin
 * behaviour that must not regress.
 *
 * Why this ticket exists (byte-verified, M0-04 capture pass 2026-09-16): the
 * owner exported plain `!GSE3!` collections from a live GSE 3.3.33 client
 * (build g942d137, WoW 12.1.0.69814). Read with the reference reader they are a
 * `{type="COLLECTION", payload}` envelope (§1.3, §3) whose empty groups are
 * CBOR **empty arrays** (major 4, zero items) — the serialisation of an empty
 * Lua table `{}` (§8). `CollectionSchema` types each group as `z.record`, so
 * `@gse/core` refuses the export with `MalformedExportError: … Variables:
 * Invalid input: expected record, received array`. This is the same class as
 * the M1-11 `MetaData.Talents` fix, at the Collection group positions.
 *
 * Evidence: the two owner captures and the Elfyau builder export are embedded
 * in `tests/helpers/m1-12-collection-captures.ts` (real bytes, with full
 * provenance), not committed as `fixtures/*.gse3` — committing them would trip
 * `tests/codec-gse3.test.ts` (every fixture file must be indexed) and the M1-08
 * index-driven grader (every indexed collection must decode + round-trip), and
 * the Elfyau builder export never decodes. The index-driven grader at the end
 * adopts a real collection fixture the moment one is indexed (M0-04 gap,
 * reported). Expectations come from `docs/GSE_FORMAT.md` §3 and §8 and the real
 * bytes, never from the implementation; byte-level claims are read with Node
 * zlib/Base64 and the reference reader, not with the codec under test.
 *
 * Reading applied, stated so the implementer can dispute it (see the report's
 * open questions): an empty group array normalises to an **empty record** `{}`
 * on decode. The encoder already canonicalises the string-keyed groups to CBOR
 * maps (major 5) and the integer-keyed `Versions` array to an integer-keyed
 * map — so these graders assert *structural* round-trip and the hard invariants
 * (integer keys stay integers, `Actions` is an array, no `Checksum` emitted),
 * not byte-for-byte identity with the game string. Whether an empty group
 * should re-emit as the game's empty **array** rather than the encoder's empty
 * **map** is left to the implementer/owner and flagged in the report, not
 * asserted here.
 */

/** `wow_version` of the owner captures; the validator needs a game version. */
const OWNER_GAME_VERSION = "12.1.0";

/** The genuine GSE 3.3.33 client captures, keyed by a short label for `%s`. */
const CLIENT: readonly [string, string][] = [
  ["owner-bundle", OWNER_BUNDLE],
  ["companion", COMPANION],
];

const payloadOf = (encoded: string): CborNode => mapGet(cborOfExport(encoded), "payload");
const groupNode = (encoded: string, group: string): CborNode => mapGet(payloadOf(encoded), group);
const memberOf = (encoded: string, group: string, name: string): CborNode =>
  mapGet(mapGet(payloadOf(encoded), group), name, `payload.${group}.${name}`);

/** Every `Checksum` key anywhere in an export's CBOR (must be none after encode). */
const checksumPaths = (encoded: string): string[] =>
  [...mapEntries(cborOfExport(encoded))]
    .filter(({ key }) => keyText(key) === "Checksum")
    .map((entry) => entry.path);

/**
 * ADR-0004: the encoder owns `Checksum`, `Dependencies` and `GSEVersion`; they
 * sit outside round-trip equality. Everything else must survive untouched.
 */
function withoutExportManaged(value: unknown): unknown {
  const copy = structuredClone(value);
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node && typeof node === "object") {
      const record = node as Record<string, unknown>;
      const meta = record["MetaData"];
      if (meta && typeof meta === "object") {
        for (const key of ["Checksum", "Dependencies", "GSEVersion"]) {
          delete (meta as Record<string, unknown>)[key];
        }
      }
      if (typeof record["funct"] === "string") delete record["Dependencies"];
      Object.values(record).forEach(visit);
    }
  };
  visit(copy);
  return copy;
}

/** The error `decode` throws, or `undefined` — for the "no longer refused" claim. */
function decodeError(encoded: string): unknown {
  try {
    decode(encoded);
    return undefined;
  } catch (error) {
    return error;
  }
}

// Harness integrity: the embedded captures are well-formed `!GSE3!` strings.
it("control: the three embedded collection captures are plain !GSE3! strings (M1-12)", () => {
  for (const capture of [OWNER_BUNDLE, COMPANION, ELFYAU]) {
    expect(capture.startsWith("!GSE3!")).toBe(true);
    expect(capture.startsWith("!GSE3!+")).toBe(false);
  }
});

// ---------------------------------------------------------------------------

describe("collection codec — genuine GSE 3.3.33 client exports decode and round-trip (M1-12)", () => {
  it.each(CLIENT)(
    "%s decodes to a collection instead of raising MalformedExportError (M1-12)",
    (_label, encoded) => {
      const error = decodeError(encoded);
      expect(error, `decode() refused the ${_label} capture: ${String(error)}`).toBeUndefined();
      expect(decode(encoded).kind).toBe("collection");
    },
  );

  it.each(CLIENT)(
    "%s re-encodes and decodes to structural equality, integer Versions keys intact, no Checksum on the wire (M1-12)",
    (_label, encoded) => {
      const first = decode(encoded);
      expect(first.kind).toBe("collection");

      const reencoded = encode("collection", first.value);
      expect(reencoded.startsWith("!GSE3!")).toBe(true);
      expect(reencoded.startsWith("!GSE3!+")).toBe(false);
      expect(checksumPaths(reencoded), "the encoder emitted a Checksum").toEqual([]);

      // Hard invariant: Versions keys are CBOR unsigned integers, Actions is an array.
      const sequences = groupNode(reencoded, "Sequences") as {
        major: 5;
        entries: [CborNode, CborNode][];
      };
      for (const [name, member] of sequences.entries) {
        const versions = mapGet(member, "Versions", `Sequences.${keyText(name)}`);
        for (const key of integerKeysOf(versions, `Sequences.${keyText(name)}.Versions`)) {
          expect(Number.isInteger(key)).toBe(true);
        }
        for (const [, version] of (versions as { major: 5; entries: [CborNode, CborNode][] })
          .entries) {
          expect(mapGet(version, "Actions").major).toBe(4);
        }
      }

      const second = decode(reencoded);
      expect(withoutExportManaged(second.value)).toEqual(withoutExportManaged(first.value));
      // Fixed point after one export: nothing drifts on a second pass.
      expect(decode(encode("collection", second.value))).toEqual(second);
    },
  );
});

describe("collection codec — empty group tables (CBOR arrays) parse to empty records (M1-12)", () => {
  // The game's shape, read straight off the capture bytes with the reference
  // reader — passes today, pinning that these exports really do carry empty
  // groups as CBOR empty arrays (major 4), the shape M1-12 must accept.
  it.each<[string, string, string]>([
    ["owner-bundle", OWNER_BUNDLE, "Variables"],
    ["companion", COMPANION, "Variables"],
    ["companion", COMPANION, "Macros"],
    ["elfyau", ELFYAU, "Variables"],
    ["elfyau", ELFYAU, "Macros"],
  ])(
    "control: the %s capture carries an empty %s group as a CBOR empty array (major 4) (M1-12)",
    (_label, encoded, group) => {
      const node = groupNode(encoded, group);
      expect(node.major, `payload.${group}`).toBe(4);
      expect((node as { major: 4; items: CborNode[] }).items).toEqual([]);
    },
  );

  it.each<[string, string, string]>([
    ["owner-bundle", OWNER_BUNDLE, "Variables"],
    ["companion", COMPANION, "Variables"],
    ["companion", COMPANION, "Macros"],
  ])(
    "decode() normalises the %s capture's %s group to an empty record, not an array (M1-12)",
    (_label, encoded, group) => {
      const value = decode(encoded).value as unknown as Record<string, unknown>;
      const decoded = value[group];
      expect(Array.isArray(decoded), `${group} decoded to an array`).toBe(false);
      expect(decoded).toEqual({});
    },
  );

  // Positive control: normalising empty groups must not empty a populated one.
  it("a populated Macros / Sequences group survives decode with every member (M1-12)", () => {
    const value = decode(OWNER_BUNDLE).value as Collection;
    expect(Object.keys(value.Macros ?? {}).length).toBe(11);
    expect(value.Macros?.["Dismount"]).toBeDefined();
    expect(Object.keys(value.Sequences ?? {}).sort()).toEqual([
      "FixtureAllBlocks",
      "GSE-Companion",
    ]);
    expect(value.Variables).toEqual({});
  });
});

describe("collection codec — game Checksum preserved on decode, never emitted on encode (M1-12)", () => {
  it.each<[string, string, Record<string, string>]>([
    ["companion", COMPANION, { "GSE-Companion": "v1:01d2cf88" }],
    [
      "owner-bundle",
      OWNER_BUNDLE,
      { "GSE-Companion": "v1:01d2cf88", FixtureAllBlocks: "v1:197a1f40" },
    ],
  ])(
    "the %s capture keeps each member's Checksum on decode and drops it on re-encode (M1-12)",
    (_label, encoded, checksums) => {
      const value = decode(encoded).value as Collection;
      // Positive control: the game's Checksum survives decode as an unknown field.
      for (const [name, checksum] of Object.entries(checksums)) {
        expect(value.Sequences?.[name]?.MetaData.Checksum).toBe(checksum);
      }
      // Re-encode emits no Checksum anywhere (AGENTS.md, ADR-0004).
      expect(checksumPaths(encode("collection", value))).toEqual([]);
    },
  );
});

describe("collection codec — unknown fields survive decode and re-encode (M1-12)", () => {
  it("an unmodelled Macro field (manageMacro) round-trips verbatim (M1-12)", () => {
    // The client writes `manageMacro`; the schema models `managedMacro` — so
    // `manageMacro` is genuinely unmodelled and must be carried, not dropped.
    const first = decode(OWNER_BUNDLE).value as Collection;
    expect((first.Macros?.["Dismount"] as Record<string, unknown>)?.["manageMacro"]).toBe(
      "/dismount\n",
    );
    // Positive control: the modelled field on the same member is also intact.
    expect(first.Macros?.["Dismount"]?.text).toBe("/dismount\n");

    const reencoded = encode("collection", first);
    expect(keyText(mapGet(memberOf(reencoded, "Macros", "Dismount"), "manageMacro"))).toBe(
      "/dismount\n",
    );
    const second = decode(reencoded).value as Collection;
    expect((second.Macros?.["Dismount"] as Record<string, unknown>)?.["manageMacro"]).toBe(
      "/dismount\n",
    );
  });
});

describe("collection codec — a clean client export validates with zero errors (M1-12)", () => {
  // The companion is the byte-genuine, PII-free capture with no embed and no
  // out-of-whitelist macro command, so it is the one that must reach 0 errors.
  // (The owner bundle carries player macros using /script and /stopspelltarget
  // and an unresolved Embed target — inherent E_UNKNOWN_COMMAND errors and an
  // EmbedNotFoundError, not an M1-12 concern; see the report.)
  it("the companion collection decodes and validates with zero errors (M1-12)", () => {
    const value = decode(COMPANION).value as Collection;
    const report = validate(value, { gameVersion: OWNER_GAME_VERSION, source: "editor" });
    expect(report.errors).toEqual([]);
  });
});

describe("collection codec — Elfyau wowlazymacros builder export: shared empty groups, Versions quirk scoped out (M1-12)", () => {
  // The Elfyau string is a third-party wowlazymacros *builder* export (ADR-0012,
  // source URL in the capture helper), not a game client export. It shares the
  // empty-group-array shape (asserted as a control above) but its sequence
  // member carries a builder-only `Macros` array in place of `Versions`. That
  // builder quirk is a distinct concern from the client empty-group fix and is
  // out of scope for M1-12; these controls document it and must stay passing.
  it("control: the Elfyau sequence member carries a builder Macros array and no Versions (M1-12)", () => {
    const member = memberOf(ELFYAU, "Sequences", "EA_DE_v0.1");
    expect(mapGet(member, "Macros", "EA_DE_v0.1.Macros").major).toBe(4);
    const hasVersions = (member as { major: 5; entries: [CborNode, CborNode][] }).entries.some(
      ([k]) => keyText(k) === "Versions",
    );
    expect(hasVersions, "the Elfyau member unexpectedly carries Versions").toBe(false);
  });

  it("control: decoding the Elfyau builder export still fails on the missing Versions, not the empty groups (M1-12)", () => {
    // M1-12's empty-group fix does not by itself make a builder export decode;
    // the remaining refusal names the sequence's absent Versions.
    const error = thrown(() => decode(ELFYAU));
    expect(error).toBeInstanceOf(MalformedExportError);
    expect((error as Error).message).toContain("Versions");
  });
});

describe("collection codec — a real collection fixture is adopted the moment one is indexed (M1-12)", () => {
  // Mirrors the M1-11 pattern: the owner captures cannot be committed as
  // fixtures until the M1-12 decoder lands (see the file header). When one is
  // promoted via `/fixture` with the `empty-group-array` edge case, this grader
  // decodes, validates and round-trips it against the real bytes.
  const rows = readFixtureIndex().filter(
    (row) =>
      row.kind === "collection" &&
      row.consent !== "synthetic" &&
      row.edge_cases.split(",").some((edge) => edge.trim() === "empty-group-array"),
  );

  if (rows.length === 0) {
    it.fails(
      "the corpus indexes a real collection with the empty-group-array edge case — M0-04 gap (M1-12)",
      () => {
        expect(rows.length, "fixtures/README.md indexes no such row").toBeGreaterThan(0);
      },
    );
  }

  if (rows.length > 0) {
    it.each(rows)(
      "$file ($consent) decodes, round-trips with integer Versions keys and drops the Checksum (M1-12)",
      (row: FixtureRow) => {
        const first = decode(readFixture(row.file));
        expect(first.kind).toBe("collection");
        const reencoded = encode("collection", first.value);
        expect(checksumPaths(reencoded)).toEqual([]);
        const second = decode(reencoded);
        expect(withoutExportManaged(second.value)).toEqual(withoutExportManaged(first.value));
      },
    );
  }
});
