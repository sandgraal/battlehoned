import { CLASSES, SPECS } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import { countSpecs, groupSpecsByClass } from "./group-specs";

describe("groupSpecsByClass", () => {
  const groups = groupSpecsByClass();

  it("groups all 40 specs into the 13 classes", () => {
    expect(groups).toHaveLength(CLASSES.length);
    expect(countSpecs(groups)).toBe(SPECS.length);
    expect(countSpecs(groups)).toBe(40);
  });

  it("orders classes by class id and specs by spec id", () => {
    expect(groups.map((group) => group.wowClass.classId)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
    ]);
    for (const group of groups) {
      const ids = group.specs.map((spec) => spec.specId);
      expect(ids).toEqual([...ids].sort((a, b) => a - b));
      for (const spec of group.specs) {
        expect(spec.classId).toBe(group.wowClass.classId);
      }
    }
  });

  it("drops a class that has no specs rather than rendering it empty", () => {
    const withoutEvokers = SPECS.filter((spec) => spec.classId !== 13);
    const result = groupSpecsByClass(withoutEvokers);
    expect(result.map((group) => group.wowClass.classId)).not.toContain(13);
    expect(countSpecs(result)).toBe(37);
  });

  it("handles an empty input", () => {
    expect(groupSpecsByClass([])).toEqual([]);
    expect(countSpecs([])).toBe(0);
  });
});
