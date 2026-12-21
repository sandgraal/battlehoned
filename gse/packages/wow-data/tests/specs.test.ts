import { describe, expect, it } from "vitest";

import {
  CLASSES,
  classifySpecId,
  getClass,
  SPEC_ID_CLASS_LIST,
  SPEC_ID_GLOBAL,
  SPECS,
  specDisplayName,
  specsForClass,
} from "../src/specs";

/**
 * The expected mapping, transcribed verbatim from `docs/GSE_FORMAT.md` §5,
 * which cites GSE `Statics.lua:95-150` (`GSE.SpecIDClassList`). Written out
 * again here on purpose: the test has to be able to fail if `specs.ts` is
 * edited, so it may not import its own expectation.
 */
const GSE_SPEC_ID_CLASS_LIST: Record<number, number> = {
  62: 8,
  63: 8,
  64: 8,
  65: 2,
  66: 2,
  70: 2,
  71: 1,
  72: 1,
  73: 1,
  102: 11,
  103: 11,
  104: 11,
  105: 11,
  250: 6,
  251: 6,
  252: 6,
  253: 3,
  254: 3,
  255: 3,
  256: 5,
  257: 5,
  258: 5,
  259: 4,
  260: 4,
  261: 4,
  262: 7,
  263: 7,
  264: 7,
  265: 9,
  266: 9,
  267: 9,
  268: 10,
  269: 10,
  270: 10,
  577: 12,
  581: 12,
  1480: 12,
  1467: 13,
  1468: 13,
  1473: 13,
};

describe("spec → class table", () => {
  it("has exactly the 40 specs GSE knows about", () => {
    expect(SPECS).toHaveLength(40);
    expect(new Set(SPECS.map((spec) => spec.specId)).size).toBe(40);
  });

  it("matches GSE.SpecIDClassList entry for entry", () => {
    expect(SPEC_ID_CLASS_LIST).toEqual(GSE_SPEC_ID_CLASS_LIST);
  });

  it("covers every class id 1–13, with no others", () => {
    const classIds = [...new Set(SPECS.map((spec) => spec.classId))].sort((a, b) => a - b);
    expect(classIds).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(CLASSES.map((entry) => entry.classId)).toEqual(classIds);
  });

  it("gives every class at least three specs and Druid four", () => {
    for (const wowClass of CLASSES) {
      expect(specsForClass(wowClass.classId).length).toBeGreaterThanOrEqual(3);
    }
    expect(specsForClass(11)).toHaveLength(4);
  });

  it("names specs the way a player would recognise them", () => {
    expect(specDisplayName(70)).toBe("Retribution Paladin");
    expect(specDisplayName(1480)).toBe("Devourer Demon Hunter");
    expect(specDisplayName(1467)).toBe("Devastation Evoker");
    expect(specDisplayName(1468)).toBe("Preservation Evoker");
    expect(specDisplayName(1473)).toBe("Augmentation Evoker");
    expect(specDisplayName(999)).toBeUndefined();
  });

  it("has a unique display name for every spec", () => {
    const names = SPECS.map((spec) => specDisplayName(spec.specId));
    expect(new Set(names).size).toBe(40);
  });

  it("classifies what MetaData.SpecID may hold", () => {
    expect(classifySpecId(SPEC_ID_GLOBAL)).toBe("global");
    expect(classifySpecId(2)).toBe("class");
    expect(classifySpecId(70)).toBe("spec");
    expect(classifySpecId(999)).toBe("unknown");
  });

  it("has a slug and a name for every class", () => {
    for (const wowClass of CLASSES) {
      expect(getClass(wowClass.classId)).toEqual(wowClass);
      expect(wowClass.slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(wowClass.name.length).toBeGreaterThan(0);
    }
  });
});
