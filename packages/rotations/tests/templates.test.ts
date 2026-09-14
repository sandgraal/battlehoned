import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { getSpec } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import { coveredSpecIds, getTemplate, RotationTemplateSchema, TEMPLATES } from "../src/index";

const TEMPLATE_DIR = join(import.meta.dirname, "..", "templates");

function templateFiles(): string[] {
  return readdirSync(TEMPLATE_DIR).filter((name) => name.endsWith(".json"));
}

describe("rotation templates", () => {
  it("ships at least one template and loads it", () => {
    expect(TEMPLATES.length).toBeGreaterThan(0);
    expect(coveredSpecIds()).toContain(70);
  });

  it("parses every file in templates/ against the schema", () => {
    const files = templateFiles();
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const raw: unknown = JSON.parse(readFileSync(join(TEMPLATE_DIR, file), "utf8"));
      const result = RotationTemplateSchema.safeParse(raw);
      expect(result.success, `${file}: ${result.error?.message ?? ""}`).toBe(true);
    }
  });

  it("names each file after the specId it declares, and that spec exists", () => {
    for (const file of templateFiles()) {
      const raw: unknown = JSON.parse(readFileSync(join(TEMPLATE_DIR, file), "utf8"));
      const template = RotationTemplateSchema.parse(raw);
      expect(file).toBe(`${template.specId}.json`);
      expect(getSpec(template.specId)).toBeDefined();
    }
  });

  it("keeps the placeholder honest about being a placeholder", () => {
    const template = getTemplate(70);
    expect(template).toBeDefined();
    expect(template?.status).toBe("placeholder");
    // Nothing in it has been verified against a source yet.
    for (const line of template?.priority ?? []) {
      expect(line.provenance).toBe("verify");
    }
  });

  it("refuses /castsequence in an everyClick line", () => {
    const base = getTemplate(70);
    const bad = {
      ...base,
      everyClick: [{ line: "/castsequence reset=10 35395, 20271", provenance: "author" }],
    };
    const result = RotationTemplateSchema.safeParse(bad);
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("castsequence");
  });

  it("refuses a spell that is both prioritised and excluded", () => {
    const base = getTemplate(70);
    const bad = { ...base, excluded: [{ spellId: 85256, why: "test" }] };
    expect(RotationTemplateSchema.safeParse(bad).success).toBe(false);
  });

  it("refuses a duplicated priority spell", () => {
    const base = getTemplate(70);
    const first = base?.priority[0];
    const bad = { ...base, priority: [first, first] };
    expect(RotationTemplateSchema.safeParse(bad).success).toBe(false);
  });

  it("applies the documented defaults", () => {
    const minimal = RotationTemplateSchema.parse({
      specId: 63,
      gameVersion: "12.1.0",
      author: "test",
      sources: [],
      priority: [{ spellId: 133, role: "filler", provenance: "verify" }],
    });
    expect(minimal.clickRate).toBe(250);
    expect(minimal.status).toBe("draft");
    expect(minimal.opener).toBeNull();
    expect(minimal.everyClick).toEqual([]);
    expect(minimal.priority[0]?.tags).toEqual([]);
  });
});
