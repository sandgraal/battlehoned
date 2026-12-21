import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { getSpec } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import {
  coveredSpecIds,
  getTemplate,
  RotationTemplateSchema,
  ShippableTemplateSchema,
  TEMPLATES,
} from "../src/index";

const TEMPLATE_DIR = join(import.meta.dirname, "..", "templates");

function templateFiles(): string[] {
  return readdirSync(TEMPLATE_DIR).filter((name) => name.endsWith(".json"));
}

describe("rotation templates", () => {
  it("ships the three hand-authored specs plus the M3-04 drafts, one per template file", () => {
    // The three hand-authored exemplars (M3-03) always ship.
    for (const specId of [63, 70, 72]) {
      expect(coveredSpecIds()).toContain(specId);
    }
    // Every template file is loaded, and coveredSpecIds is exactly the files.
    expect(TEMPLATES).toHaveLength(templateFiles().length);
    const fileSpecIds = templateFiles()
      .map((file) => Number(file.replace(/\.json$/, "")))
      .sort((a, b) => a - b);
    expect(coveredSpecIds()).toEqual(fileSpecIds);
  });

  it("parses every file in templates/ against the shippable schema", () => {
    const files = templateFiles();
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const raw: unknown = JSON.parse(readFileSync(join(TEMPLATE_DIR, file), "utf8"));
      const result = ShippableTemplateSchema.safeParse(raw);
      expect(result.success, `${file}: ${result.error?.message ?? ""}`).toBe(true);
    }
  });

  it("names each file after the specId it declares, and that spec exists", () => {
    for (const file of templateFiles()) {
      const raw: unknown = JSON.parse(readFileSync(join(TEMPLATE_DIR, file), "utf8"));
      const template = ShippableTemplateSchema.parse(raw);
      expect(file).toBe(`${template.specId}.json`);
      expect(getSpec(template.specId)).toBeDefined();
    }
  });

  it("no longer ships a placeholder: every template is a draft with sources and a floor", () => {
    for (const template of TEMPLATES) {
      expect(template.status, `spec ${template.specId}`).toBe("draft");
      expect(template.sources.length, `spec ${template.specId}`).toBeGreaterThan(0);
      expect(template.minTemplateLevel, `spec ${template.specId}`).toBe(10);
    }
  });

  it("refuses /castsequence in an everyClick line of a real template", () => {
    const base = getTemplate(70);
    const bad = {
      ...base,
      everyClick: [{ line: "/castsequence reset=combat 20271, 35395", provenance: "author" }],
    };
    const result = RotationTemplateSchema.safeParse(bad);
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("castsequence");
  });

  it("refuses a spell that is both prioritised and excluded", () => {
    const base = getTemplate(70);
    const first = base?.priority[0];
    expect(first).toBeDefined();
    const bad = {
      ...base,
      excluded: [
        ...(base?.excluded ?? []),
        { spellId: first?.spellId, why: "test", provenance: "author" },
      ],
    };
    const result = RotationTemplateSchema.safeParse(bad);
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("is excluded but pressed");
  });

  it("refuses a duplicated priority spell", () => {
    const base = getTemplate(70);
    const first = base?.priority[0];
    const bad = { ...base, priority: [first, first] };
    expect(RotationTemplateSchema.safeParse(bad).success).toBe(false);
  });
});
