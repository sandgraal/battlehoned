import { describe, expect, it } from "vitest";

import {
  BLOCK_TYPES,
  BlockSchema,
  contentHash,
  compile,
  decode,
  encode,
  fromIntegerKeyMap,
  isKnownBlockType,
  isKnownSecureButtonType,
  isKnownStepFunction,
  NotImplementedError,
  scanDependencies,
  SequenceSchema,
  simulate,
  toIntegerKeyMap,
  validate,
} from "../src/index";

/**
 * The block shapes below are transcribed from the documented examples in
 * `docs/GSE_FORMAT.md` §2.3, which cite `GSE/API/Statics.lua` and
 * `Storage.lua`. They are shape evidence only — a wire-format claim needs a
 * real fixture (see `fixtures/README.md`), which arrives with M1-02.
 */
describe("GSE3 block schemas", () => {
  it("parses the documented Action block", () => {
    const block = BlockSchema.parse({ Type: "Action", type: "macro", macro: "/cast 34026" });
    expect(block).toMatchObject({ Type: "Action", type: "macro", macro: "/cast 34026" });
  });

  it("keeps Type and type distinct and case-significant", () => {
    const parsed = BlockSchema.parse({ Type: "Action", type: "spell", spell: 34026 });
    expect(parsed.Type).toBe("Action");
    expect((parsed as Record<string, unknown>)["type"]).toBe("spell");
    // A lowercase block kind is not a block kind.
    expect(BlockSchema.safeParse({ type: "Action", macro: "/cast 34026" }).success).toBe(false);
  });

  it("parses a Pause block by Clicks and by MS", () => {
    expect(BlockSchema.parse({ Type: "Pause", Clicks: 3 })).toMatchObject({ Clicks: 3 });
    expect(BlockSchema.parse({ Type: "Pause", MS: "GCD" })).toMatchObject({ MS: "GCD" });
  });

  it("parses a Loop block whose integer keys are its children", () => {
    const loop = BlockSchema.parse({
      1: { Type: "Action", type: "macro", macro: "/cast 35395" },
      2: { Type: "Pause", Clicks: 2 },
      Type: "Loop",
      Repeat: "3",
      StepFunction: "Sequential",
    });
    expect(loop).toMatchObject({ Type: "Loop", Repeat: "3", StepFunction: "Sequential" });
    expect((loop as Record<string, unknown>)["1"]).toMatchObject({ Type: "Action" });
  });

  it("rejects a Loop child that is not a block", () => {
    // Not a table at all.
    expect(BlockSchema.safeParse({ 1: "/cast 34026", Type: "Loop" }).success).toBe(false);
    // A known Type whose shape is wrong: an If without its true branch.
    expect(BlockSchema.safeParse({ 1: { Type: "If" }, Type: "Loop" }).success).toBe(false);
  });

  it("parses an If block with both branches", () => {
    const ifBlock = BlockSchema.parse({
      1: [{ Type: "Action", type: "macro", macro: "/cast 85256" }],
      2: [{ Type: "Action", type: "macro", macro: "/cast 35395" }],
      Type: "If",
      Variable: "=GSE.V.MyVariable()",
    });
    expect(ifBlock).toMatchObject({ Type: "If", Variable: "=GSE.V.MyVariable()" });
  });

  it("parses an Embed block and a Repeat block", () => {
    expect(BlockSchema.parse({ Type: "Embed", Sequence: "Other" })).toMatchObject({
      Sequence: "Other",
    });
    expect(
      BlockSchema.parse({ Type: "Repeat", type: "macro", macro: "/cast 34026", Interval: 3 }),
    ).toMatchObject({ Interval: 3 });
  });

  it("still discriminates the six known types", () => {
    for (const Type of BLOCK_TYPES) {
      const sample = Type === "If" ? { Type, 1: [{ Type: "Action", macro: "/cast 1" }] } : { Type };
      const parsed = BlockSchema.parse(sample);
      expect(parsed.Type).toBe(Type);
      expect(isKnownBlockType(parsed.Type)).toBe(true);
    }
    // A known Type still has to satisfy its own schema; the catch-all does not
    // rescue it.
    expect(BlockSchema.safeParse({ Type: "If" }).success).toBe(false);
    expect(BlockSchema.safeParse({ Type: "Pause", Clicks: "three" }).success).toBe(false);
  });

  it("round-trips a block type GSE has not shipped yet", () => {
    const future = {
      Type: "Conditional",
      Predicate: "=GSE.V.Something()",
      1: [{ Type: "Action", type: "macro", macro: "/cast 34026" }],
      Nested: { deep: [1, { a: "b" }] },
    };
    const parsed = BlockSchema.parse(future);
    expect(isKnownBlockType(parsed.Type)).toBe(false);
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(future);
  });

  it("round-trips an unknown secure-button type and step function", () => {
    const action = BlockSchema.parse({ Type: "Action", type: "flightstyle", macro: "/cast 1" });
    expect((action as Record<string, unknown>)["type"]).toBe("flightstyle");
    expect(isKnownSecureButtonType("flightstyle")).toBe(false);
    expect(isKnownSecureButtonType("macro")).toBe(true);
    // `click` is the compiler's Pause no-op (§2.4), not an author-set value.
    expect(isKnownSecureButtonType("click")).toBe(false);

    const loop = BlockSchema.parse({ Type: "Loop", StepFunction: "WeightedRandom" });
    expect((loop as Record<string, unknown>)["StepFunction"]).toBe("WeightedRandom");
    expect(isKnownStepFunction("WeightedRandom")).toBe(false);
    expect(isKnownStepFunction("Priority")).toBe(true);
  });

  it("preserves an unknown key rather than dropping it", () => {
    const parsed = BlockSchema.parse({
      Type: "Action",
      type: "macro",
      macro: "/cast 34026",
      SomeFutureGSEKey: { nested: [1, 2, 3] },
    });
    expect((parsed as Record<string, unknown>)["SomeFutureGSEKey"]).toEqual({ nested: [1, 2, 3] });
  });
});

describe("Sequence schema", () => {
  const sequence = {
    MetaData: {
      Name: "Ret",
      Author: "Fixture@Realm",
      SpecID: 70,
      GSEVersion: 3030,
      Raid: 2,
      SomeUnmodelledMetaKey: "kept",
    },
    Versions: {
      1: { Actions: [{ Type: "Action", type: "macro", macro: "/cast 85256" }], Label: "Default" },
      3: { Actions: [{ Type: "Pause", Clicks: 1 }], StepFunction: "Priority" },
    },
    WeakAuras: {},
    SomeUnmodelledTopLevelKey: 1,
  };

  it("parses a sparse integer-keyed Versions map and keeps unknown keys", () => {
    const parsed = SequenceSchema.parse(sequence);
    expect(Object.keys(parsed.Versions).sort()).toEqual(["1", "3"]);
    expect((parsed as Record<string, unknown>)["SomeUnmodelledTopLevelKey"]).toBe(1);
    expect((parsed.MetaData as Record<string, unknown>)["SomeUnmodelledMetaKey"]).toBe("kept");
    expect(parsed.MetaData.Raid).toBe(2);
  });

  it("refuses a non-integer Versions key", () => {
    const bad = { ...sequence, Versions: { "1.5": { Actions: [] } } };
    expect(SequenceSchema.safeParse(bad).success).toBe(false);
  });

  it("carries a whole sequence containing an unknown block through JSON unchanged", () => {
    const withFutureBlock = {
      MetaData: { Name: "Patch day", SpecID: 70, SomeNewMetaKey: [1, 2] },
      Versions: {
        1: {
          Actions: [
            { Type: "Action", type: "macro", macro: "/cast 85256" },
            { Type: "TotallyNewBlockType", Whatever: { nested: true } },
            { Type: "Loop", 1: { Type: "AlsoNew", x: 1 }, Repeat: "2" },
          ],
          NewVersionKey: "kept",
        },
      },
    };
    const parsed = SequenceSchema.parse(withFutureBlock);
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(withFutureBlock);
  });

  it("round-trips Versions keys to real integers", () => {
    const parsed = SequenceSchema.parse(sequence);
    const asMap = toIntegerKeyMap(parsed.Versions);
    expect([...asMap.keys()]).toEqual([1, 3]);
    expect(Object.keys(fromIntegerKeyMap(asMap)).sort()).toEqual(["1", "3"]);
  });
});

describe("public API stubs", () => {
  const cases: [string, () => unknown, string][] = [
    ["decode", () => decode("!GSE3!x"), "M1-03"],
    ["encode", () => encode("sequence", { MetaData: {}, Versions: {} }), "M1-03"],
    ["compile", () => compile({}), "M1-05"],
    ["simulate", () => simulate([], { clicks: 1 }), "M1-05"],
    [
      "validate",
      () => validate({ MetaData: {}, Versions: {} }, { gameVersion: "12.1.0" }),
      "M1-06",
    ],
    ["scanDependencies", () => scanDependencies({ MetaData: {}, Versions: {} }), "M1-07"],
    ["contentHash", () => contentHash({ MetaData: {}, Versions: {} }), "M1-07"],
  ];

  it.each(cases)("%s throws NotImplementedError naming its ticket", (_name, call, ticket) => {
    expect(call).toThrow(NotImplementedError);
    try {
      call();
    } catch (error) {
      expect((error as NotImplementedError).ticket).toBe(ticket);
    }
  });
});
