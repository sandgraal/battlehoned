import { decode, encode } from "@gse/core";
import type { Sequence } from "@gse/core";
import { describe, expect, it } from "vitest";

import {
  addVersion,
  changeBlockType,
  childPath,
  clearRoute,
  coerceIdField,
  danglingRoutes,
  getRoute,
  getVersionActions,
  ifBranch,
  ifBranchPath,
  listVersionKeys,
  loopChildren,
  newBlock,
  newSequenceBody,
  patchVersion,
  removeVersion,
  ROUTING_CONTEXTS,
  setBlockField,
  setRoute,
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

describe("sequence-model version routing", () => {
  function twoVersions(): Sequence {
    return {
      MetaData: { Name: "Routed", GSEVersion: 3300 },
      Versions: {
        1: { Label: "Single Target", Actions: [] },
        2: { Label: "AoE", Actions: [] },
      },
    };
  }

  it("lists the MetaData context keys with Default last", () => {
    expect(ROUTING_CONTEXTS[ROUTING_CONTEXTS.length - 1]).toBe("Default");
    expect(ROUTING_CONTEXTS).toContain("Raid");
    expect(ROUTING_CONTEXTS).toContain("PVP");
    expect(ROUTING_CONTEXTS).toContain("MythicPlus");
  });

  it("routes a context to an existing version and reads it back", () => {
    const routed = setRoute(twoVersions(), "Raid", 2);
    expect(getRoute(routed, "Raid")).toBe(2);
    // The target is stored as a plain integer number, never a string.
    expect(typeof (routed.MetaData as Record<string, unknown>).Raid).toBe("number");
    expect(Number.isInteger((routed.MetaData as Record<string, unknown>).Raid)).toBe(true);
  });

  it("refuses to route a context to a version that does not exist (no dangling route)", () => {
    const seq = twoVersions();
    const attempted = setRoute(seq, "Raid", 9);
    expect(attempted).toBe(seq); // unchanged: a missing target is a no-op
    expect(getRoute(attempted, "Raid")).toBeUndefined();
  });

  it("clears a route, letting the context fall through to Default", () => {
    let seq = setRoute(twoVersions(), "MythicPlus", 2);
    expect(getRoute(seq, "MythicPlus")).toBe(2);
    seq = clearRoute(seq, "MythicPlus");
    expect(getRoute(seq, "MythicPlus")).toBeUndefined();
    expect(Object.hasOwn(seq.MetaData, "MythicPlus")).toBe(false);
  });

  it("prunes routes to a version when that version is removed (never a dangling route)", () => {
    let seq = twoVersions();
    seq = setRoute(seq, "Raid", 2);
    seq = setRoute(seq, "Default", 1);
    seq = removeVersion(seq, 2);
    expect(listVersionKeys(seq)).toEqual([1]);
    expect(getRoute(seq, "Raid")).toBeUndefined();
    // A route to a surviving version is left intact.
    expect(getRoute(seq, "Default")).toBe(1);
    expect(danglingRoutes(seq)).toEqual([]);
  });

  it("flags a dangling route carried in from an imported sequence", () => {
    const imported: Sequence = {
      MetaData: { Name: "Imported", GSEVersion: 3300, Raid: 7 },
      Versions: { 1: { Label: "Only", Actions: [] } },
    };
    expect(danglingRoutes(imported)).toEqual(["Raid"]);
  });

  it("keeps routing keys and version targets as integers through an @gse/core round-trip", () => {
    let seq = twoVersions();
    seq = setRoute(seq, "Raid", 2);
    seq = setRoute(seq, "MythicPlus", 1);
    seq = setRoute(seq, "Default", 1);

    const decoded = decode(encode("sequence", seq)).value as Sequence;
    const meta = decoded.MetaData as Record<string, unknown>;

    // The routing VALUES survive as CBOR integers, never strings.
    expect(meta.Raid).toBe(2);
    expect(meta.MythicPlus).toBe(1);
    expect(meta.Default).toBe(1);
    for (const context of ["Raid", "MythicPlus", "Default"] as const) {
      expect(typeof meta[context]).toBe("number");
      expect(Number.isInteger(meta[context])).toBe(true);
    }
    // The routing TARGETS are integer keys that exist in the sparse Versions map.
    expect(Object.keys(decoded.Versions).sort()).toEqual(["1", "2"]);
    expect(danglingRoutes(decoded)).toEqual([]);
  });
});
