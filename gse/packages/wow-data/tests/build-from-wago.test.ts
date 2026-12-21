/**
 * Unit coverage for the generator's pure pieces: the CSV parser and the
 * derivation helpers. The end-to-end join is proven against the committed real
 * data in `data.test.ts` (the 45 MB DB2 cache is gitignored and absent in CI);
 * these small constructed inputs exercise the parsing and the class-SkillLine
 * disambiguation logic directly, including its failure modes.
 */
import { describe, expect, it } from "vitest";

import {
  detectClassSkillLine,
  gameVersionOf,
  iterRecords,
  learnLevel,
  type Row,
  slugify,
} from "../scripts/build-from-wago.ts";

describe("iterRecords (CSV)", () => {
  it("maps each data row onto the header", () => {
    const rows = [...iterRecords("ID,Name\n1,Alpha\n2,Beta\n")];
    expect(rows).toEqual([
      { ID: "1", Name: "Alpha" },
      { ID: "2", Name: "Beta" },
    ]);
  });

  it("handles quoted fields with commas, doubled quotes and CRLF", () => {
    const csv = 'ID,Name\r\n1,"Smite, Jr."\r\n2,"a ""quoted"" name"\r\n';
    const rows = [...iterRecords(csv)];
    expect(rows[0]?.Name).toBe("Smite, Jr.");
    expect(rows[1]?.Name).toBe('a "quoted" name');
  });

  it("handles a newline inside a quoted field", () => {
    const rows = [...iterRecords('ID,Desc\n1,"line one\nline two"\n')];
    expect(rows).toHaveLength(1);
    expect(rows[0]?.Desc).toBe("line one\nline two");
  });

  it("reads the final row when the file has no trailing newline", () => {
    const rows = [...iterRecords("ID,Name\n7,Last")];
    expect(rows).toEqual([{ ID: "7", Name: "Last" }]);
  });

  it("fills missing trailing columns with empty strings", () => {
    const rows = [...iterRecords("ID,A,B\n1,x\n")];
    expect(rows[0]).toEqual({ ID: "1", A: "x", B: "" });
  });
});

describe("learnLevel", () => {
  const row = (fields: Partial<Row>): Row => ({
    DifficultyID: "0",
    SpellLevel: "0",
    BaseLevel: "0",
    ...fields,
  });

  it("prefers SpellLevel, falls back to BaseLevel, else null", () => {
    const levels = new Map<string, Row>([
      ["10", row({ SpellLevel: "6", BaseLevel: "3" })],
      ["20", row({ SpellLevel: "0", BaseLevel: "8" })],
      ["30", row({ SpellLevel: "0", BaseLevel: "0" })],
    ]);
    expect(learnLevel(levels, "10")).toBe(6);
    expect(learnLevel(levels, "20")).toBe(8);
    expect(learnLevel(levels, "30")).toBeNull();
    expect(learnLevel(levels, "999")).toBeNull();
  });
});

describe("detectClassSkillLine", () => {
  const CLASS_BIT_PALADIN = String(1 << (2 - 1)); // classId 2 → bit 2

  const skillLineById = new Map<string, Row>([
    ["800", { ID: "800", CategoryID: "7", DisplayName_lang: "Paladin" }],
    ["960", { ID: "960", CategoryID: "7", DisplayName_lang: "Runeforging" }],
    ["2808", { ID: "2808", CategoryID: "9", DisplayName_lang: "Racial - Dracthyr" }],
    ["810", { ID: "810", CategoryID: "12", DisplayName_lang: "All - Glyphs" }],
  ]);

  it("picks the class-named line in the Class Skills category (7)", () => {
    const srci: Row[] = [
      { SkillID: "800", ClassMask: CLASS_BIT_PALADIN },
      { SkillID: "960", ClassMask: CLASS_BIT_PALADIN }, // category 7 but named Runeforging
      { SkillID: "810", ClassMask: CLASS_BIT_PALADIN }, // shared glyph line
      { SkillID: "2808", ClassMask: CLASS_BIT_PALADIN }, // racial line
    ];
    expect(detectClassSkillLine(srci, skillLineById, 2, "Paladin")).toBe("800");
  });

  it("throws when the class has no matching Class Skills line", () => {
    const srci: Row[] = [{ SkillID: "810", ClassMask: CLASS_BIT_PALADIN }];
    expect(() => detectClassSkillLine(srci, skillLineById, 2, "Paladin")).toThrow(/no "Paladin"/);
  });

  it("throws when two lines match (ambiguous), rather than guessing", () => {
    const withDup = new Map(skillLineById);
    withDup.set("801", { ID: "801", CategoryID: "7", DisplayName_lang: "Paladin" });
    const srci: Row[] = [
      { SkillID: "800", ClassMask: CLASS_BIT_PALADIN },
      { SkillID: "801", ClassMask: CLASS_BIT_PALADIN },
    ];
    expect(() => detectClassSkillLine(srci, withDup, 2, "Paladin")).toThrow(/ambiguous/);
  });
});

describe("slugify / gameVersionOf", () => {
  it("slugifies class names", () => {
    expect(slugify("Death Knight")).toBe("death-knight");
    expect(slugify("Demon Hunter")).toBe("demon-hunter");
    expect(slugify("Mage")).toBe("mage");
  });

  it("takes the three-part game version from a wago build", () => {
    expect(gameVersionOf("12.1.0.69814")).toBe("12.1.0");
    expect(gameVersionOf("12.2.0.70000")).toBe("12.2.0");
  });
});
