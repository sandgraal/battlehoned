import { decode, encode } from "@gse/core";
import type { Sequence } from "@gse/core";
import { describe, expect, it } from "vitest";

import {
  addVersion,
  changeBlockType,
  childPath,
  coerceIdField,
  getVersionActions,
  ifBranch,
  ifBranchPath,
  listVersionKeys,
  loopChildren,
  newBlock,
  newSequenceBody,
  patchVersion,
  removeVersion,
  setBlockField,
  setVersionActions,
  withIfBranch,
  withLoopChildren,
} from "./sequence-model";

describe("sequence-model version map", () => {
  it("seeds a new sequence with one Default version at integer key 1", () => {
    const body = newSequenceBody("Ret single-target");
    expect(listVersionKeys(body)).toEqual([1]);
    expect(body.MetaData.Name).toBe("Ret single-target");
    expect(getVersionActions(body, 1)).toEqual([]);
  });

  it("adds a version at the next unused integer key and keeps existing keys", () => {
    const body: Sequence = {
      MetaData: {},
      Versions: { 1: { Label: "A" }, 3: { Label: "B" } },
    };
    const { seq, key } = addVersion(body);
    expect(key).toBe(4);
    expect(listVersionKeys(seq)).toEqual([1, 3, 4]);
  });

  it("removes a version, leaving the map sparser without renumbering", () => {
    const body: Sequence = {
      MetaData: {},
      Versions: { 1: { Label: "A" }, 3: { Label: "B" }, 5: { Label: "C" } },
    };
    const next = removeVersion(body, 3);
    expect(listVersionKeys(next)).toEqual([1, 5]);
  });

  it("never removes the last remaining version", () => {
    const body = newSequenceBody("Solo");
    expect(removeVersion(body, 1)).toBe(body);
  });

  it("preserves a sparse integer-keyed Versions map through an @gse/core round-trip", () => {
    // Build a sparse map [1] and [3], edit each version, then encode + decode.
    let body: Sequence = {
      MetaData: { Name: "Sparse", GSEVersion: 3300 },
      Versions: {
        1: { Label: "ST", Actions: [] },
        3: { Label: "AoE", Actions: [] },
      },
    };
    body = setVersionActions(body, 1, [newBlock("Action")]);
    body = setVersionActions(body, 3, [newBlock("Pause")]);
    body = patchVersion(body, 3, { Label: "Cleave" });

    const decoded = decode(encode("sequence", body));
    const versions = (decoded.value as Sequence).Versions;
    // Keys survive as canonical integer spellings — never renumbered, never string-coerced.
    expect(Object.keys(versions).sort()).toEqual(["1", "3"]);
    expect((versions as Record<string, { Label?: string }>)["3"]!.Label).toBe("Cleave");
  });
});

describe("sequence-model blocks", () => {
  it("builds a default block for each of the six types", () => {
    expect(newBlock("Action").Type).toBe("Action");
    expect(newBlock("Repeat").Type).toBe("Repeat");
    expect(newBlock("Pause").Type).toBe("Pause");
    expect(newBlock("Loop").Type).toBe("Loop");
    expect(newBlock("If").Type).toBe("If");
    expect(newBlock("Embed").Type).toBe("Embed");
  });

  it("carries the secure-button payload when promoting an Action to a Repeat", () => {
    const action = setBlockField(newBlock("Action"), "spell", 34026);
    const repeat = changeBlockType(action, "Repeat");
    expect(repeat.Type).toBe("Repeat");
    expect((repeat as Record<string, unknown>).spell).toBe(34026);
  });

  it("coerces an all-digit id to a number but keeps an expression as a string", () => {
    expect(coerceIdField("34026")).toBe(34026);
    expect(coerceIdField("=GSE.V.X()")).toBe("=GSE.V.X()");
    expect(coerceIdField("  ")).toBeUndefined();
  });

  it("reads and rewrites Loop children by contiguous integer keys", () => {
    const loop = newBlock("Loop");
    const withChildren = withLoopChildren(loop, [newBlock("Action"), newBlock("Pause")]);
    expect(Object.keys(withChildren)).toEqual(expect.arrayContaining(["1", "2", "Type"]));
    expect(loopChildren(withChildren)).toHaveLength(2);
    // Config keys survive.
    expect((withChildren as Record<string, unknown>).StepFunction).toBe("Sequential");
  });

  it("keeps Loop children integer-keyed through an @gse/core round-trip", () => {
    const loop = withLoopChildren(newBlock("Loop"), [
      setBlockField(newBlock("Action"), "spell", 1),
      setBlockField(newBlock("Action"), "spell", 2),
    ]);
    const body: Sequence = {
      MetaData: { Name: "Loopy", GSEVersion: 3300 },
      Versions: { 1: { Label: "Default", Actions: [loop] } },
    };
    const decoded = decode(encode("sequence", body));
    const decodedLoop = (decoded.value as Sequence).Versions["1"]!.Actions?.[0] as Record<
      string,
      unknown
    >;
    expect(Object.keys(decodedLoop)).toEqual(expect.arrayContaining(["1", "2"]));
    expect(loopChildren(decodedLoop as never)).toHaveLength(2);
  });

  it("manages If branches at [1] and [2], removing an emptied false branch", () => {
    let block = newBlock("If");
    block = withIfBranch(block, 1, [newBlock("Action")]);
    block = withIfBranch(block, 2, [newBlock("Pause")]);
    expect(ifBranch(block, 1)).toHaveLength(1);
    expect(ifBranch(block, 2)).toHaveLength(1);
    block = withIfBranch(block, 2, []);
    expect(Object.hasOwn(block, "2")).toBe(false);
  });

  it("builds compiler-shaped dotted block paths", () => {
    expect(childPath(undefined, 0)).toBe("1");
    expect(childPath("2", 2)).toBe("2.3");
    expect(ifBranchPath("2", 1, 0)).toBe("2.1.1");
    expect(ifBranchPath("2", 2, 1)).toBe("2.2.2");
  });
});
