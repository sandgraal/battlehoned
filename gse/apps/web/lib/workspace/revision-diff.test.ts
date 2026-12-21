import { contentHash, type GseObject } from "@gse/core";
import { describe, expect, it } from "vitest";

import { fixtureBody } from "@/lib/store/test-support";

import { diffModels, type StructuralChange } from "./revision-diff";

/** The real (synthetic) corpus sequence, decoded via `@gse/core`. */
function baseSequence(): Record<string, unknown> {
  return structuredClone(fixtureBody()) as Record<string, unknown>;
}

function versionOne(seq: Record<string, unknown>): Record<string, unknown> {
  const versions = seq["Versions"] as Record<string, unknown>;
  return versions["1"] as Record<string, unknown>;
}

function actionsOf(seq: Record<string, unknown>): unknown[] {
  return versionOne(seq)["Actions"] as unknown[];
}

function find(changes: StructuralChange[], dotted: string): StructuralChange | undefined {
  return changes.find((c) => c.dottedPath === dotted);
}

describe("diffModels", () => {
  it("reports identical bodies as identical with no changes, whatever the key order", () => {
    const before = baseSequence();
    // Rebuild MetaData with its keys in a different insertion order.
    const meta = before["MetaData"] as Record<string, unknown>;
    const reordered = Object.fromEntries(
      Object.keys(meta)
        .reverse()
        .map((key) => [key, meta[key]]),
    );
    const after = { ...before, MetaData: reordered };

    const diff = diffModels(before as unknown as GseObject, after as unknown as GseObject);
    expect(diff.identical).toBe(true);
    expect(diff.changes).toHaveLength(0);
  });

  it("reports an added block, a removed block, a changed field, a version-tab change, and a preserved unknown field", () => {
    const base = baseSequence();
    const blocks = actionsOf(base);
    const [a0, a1, , a3] = blocks;

    // before: three version tabs; an unknown MetaData field is present.
    const before = baseSequence();
    (before["MetaData"] as Record<string, unknown>)["Wobble"] = "v1";
    before["Versions"] = {
      "1": { ...versionOne(before), Actions: [a0, a1] },
      "2": { Actions: [a0, a3] },
      "3": { Actions: [a0, a1] },
    };

    // after: version "2" gone; a block added to "1"; a block removed from "3";
    // a known field changed; the unknown field changed (not dropped).
    const after = baseSequence();
    const afterMeta = after["MetaData"] as Record<string, unknown>;
    afterMeta["Wobble"] = "v2";
    afterMeta["Author"] = "Changed Author";
    after["Versions"] = {
      "1": { ...versionOne(after), Actions: [a0, a1, a3] },
      "3": { Actions: [a0] },
    };

    const diff = diffModels(before as unknown as GseObject, after as unknown as GseObject);
    expect(diff.identical).toBe(false);

    // Added block: a new element at the end of version 1's Actions.
    const added = find(diff.changes, "Versions.1.Actions.2");
    expect(added).toMatchObject({ kind: "added", role: "block" });
    expect(added?.after).toEqual(a3);

    // Removed block: version 3 lost its second action.
    const removed = find(diff.changes, "Versions.3.Actions.1");
    expect(removed).toMatchObject({ kind: "removed", role: "block" });
    expect(removed?.before).toEqual(a1);

    // Version-tab change: version "2" was removed entirely.
    const versionTab = find(diff.changes, "Versions.2");
    expect(versionTab).toMatchObject({ kind: "removed", role: "version" });
    // The integer map key stays a canonical string, never a number.
    expect(versionTab?.path[1]).toBe("2");

    // Changed known field.
    const author = find(diff.changes, "MetaData.Author");
    expect(author).toMatchObject({ kind: "changed", role: "field", unknownField: false });
    expect(author?.before).toBe("WebApp@Example");
    expect(author?.after).toBe("Changed Author");

    // The unknown, preserved field shows up rather than being dropped.
    const wobble = find(diff.changes, "MetaData.Wobble");
    expect(wobble).toMatchObject({ kind: "changed", role: "field", unknownField: true });
    expect(wobble?.before).toBe("v1");
    expect(wobble?.after).toBe("v2");
  });

  it("collapses a whole added block into a single change, not one per field", () => {
    const before = baseSequence();
    before["Versions"] = { "1": { Actions: [] } };
    const after = baseSequence();
    const newBlock = { Type: "Action", type: "macro", macro: "/cast 42" };
    after["Versions"] = { "1": { Actions: [newBlock] } };

    const diff = diffModels(before as unknown as GseObject, after as unknown as GseObject);
    const blockChanges = diff.changes.filter((c) => c.dottedPath.startsWith("Versions.1.Actions"));
    expect(blockChanges).toHaveLength(1);
    expect(blockChanges[0]).toMatchObject({
      kind: "added",
      role: "block",
      dottedPath: "Versions.1.Actions.0",
    });
    expect(blockChanges[0]?.after).toEqual(newBlock);
  });

  it("reports a changed field inside a block at the field's path", () => {
    const base = baseSequence();
    const block = actionsOf(base)[0] as Record<string, unknown>;

    const before = baseSequence();
    before["Versions"] = { "1": { Actions: [{ ...block, Icon: "old" }] } };
    const after = baseSequence();
    after["Versions"] = { "1": { Actions: [{ ...block, Icon: "new" }] } };

    const diff = diffModels(before as unknown as GseObject, after as unknown as GseObject);
    const change = find(diff.changes, "Versions.1.Actions.0.Icon");
    expect(change).toMatchObject({ kind: "changed", role: "field", after: "new" });
  });

  it("agrees with @gse/core content hashing on whether two bodies differ", () => {
    const before = baseSequence();
    const after = baseSequence();
    (after["MetaData"] as Record<string, unknown>)["Author"] = "Someone Else";

    const differ =
      contentHash(before as unknown as GseObject) !== contentHash(after as unknown as GseObject);
    expect(differ).toBe(true);
    expect(
      diffModels(before as unknown as GseObject, after as unknown as GseObject).identical,
    ).toBe(false);
  });
});
