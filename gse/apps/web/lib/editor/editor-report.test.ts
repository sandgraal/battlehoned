import { compile } from "@gse/core";
import type { Sequence, Version } from "@gse/core";
import { describe, expect, it } from "vitest";

import {
  blockLengthsForVersion,
  buildEditorReport,
  findingsForBlock,
  overStepLimit,
  stepCountForVersion,
} from "./editor-report";

/** A version with `n` sequential spell actions compiles to exactly `n` steps. */
function versionWithSpells(n: number): Version {
  return {
    Label: "Default",
    Actions: Array.from({ length: n }, (_, i) => ({
      Type: "Action" as const,
      type: "spell" as const,
      spell: i + 1,
    })),
  };
}

function sequenceOf(version: Version): Sequence {
  return { MetaData: { Name: "Test", GSEVersion: 3300 }, Versions: { 1: version } };
}

describe("buildEditorReport", () => {
  it("reports a step count equal to compile()'s length", () => {
    const version = versionWithSpells(5);
    const { report } = buildEditorReport(sequenceOf(version));
    const fromCompile = compile(version).length;
    expect(stepCountForVersion(report, 1)).toBe(fromCompile);
    expect(overStepLimit(stepCountForVersion(report, 1))).toBe(false);
  });

  it("flags a version that compiles past the 255-step limit", () => {
    // 30 blocks under a Priority loop → 30·31/2 = 465 steps.
    const loop = {
      Type: "Loop" as const,
      StepFunction: "Priority" as const,
      ...Object.fromEntries(
        Array.from({ length: 30 }, (_, i) => [
          String(i + 1),
          { Type: "Action", type: "spell", spell: i + 1 },
        ]),
      ),
    };
    const version: Version = { Label: "AoE", Actions: [loop] };
    const { report } = buildEditorReport(sequenceOf(version));
    const count = stepCountForVersion(report, 1);
    expect(count).toBe(compile(version).length);
    expect(count).toBeGreaterThan(255);
    expect(overStepLimit(count)).toBe(true);
  });

  it("surfaces a per-block E_BLOCK_255 finding on the offending block", () => {
    const version: Version = {
      Label: "Default",
      Actions: [{ Type: "Action", type: "macro", macro: `/cast ${"x".repeat(300)}` }],
    };
    const { report } = buildEditorReport(sequenceOf(version));
    const findings = findingsForBlock(report, 1, "1");
    expect(findings.some((f) => f.ruleId === "E_BLOCK_255")).toBe(true);
    // And that block's compiled length is over the limit.
    expect(blockLengthsForVersion(report, 1)["1"]).toBeGreaterThan(255);
  });

  it("never throws when an Embed cannot be resolved — it counts as no steps", () => {
    const version: Version = {
      Label: "Default",
      Actions: [{ Type: "Embed", Sequence: "SomeOtherSequence" }],
    };
    const { report, error } = buildEditorReport(sequenceOf(version));
    expect(error).toBeUndefined();
    expect(stepCountForVersion(report, 1)).toBe(0);
  });
});
