/**
 * Draft templates (M3-04): specs beyond the three hand-authored exemplars,
 * drafted from SimulationCraft APLs with `verify` tags on everything not
 * confirmed in game (owner ticket M0-04). Each is graded exactly like the
 * exemplars on the two gates the ticket names:
 *
 * 1. the shippable schema bound to the spec's real DB2 fixture
 *    (`templateSchemaWithSpellData`): every id exists, no pressed line names a
 *    passive spell, every unlock matches DB2 evidence, and every choice-node
 *    or `grantedVia` pick is `verify: true`; and
 * 2. the M4-02 generator: `generateBundle` produces `report.errors == []` at
 *    max level and a representative mid level.
 *
 * The deeper hand-authored bookkeeping (levelling-order notes, the published
 * step-count table, the Alt-hold latency figure) stays in
 * `template-content.test.ts`, scoped to the exemplars it was written for; a
 * draft is refined toward that bar by M5-05 and in-game testing. Nothing here
 * reaches the network: fixtures are replayed from the committed JSON.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { createSpellResolver, CURRENT_GAME_VERSION, getSpec } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import { type Bundle, generateBundle, getTemplate, type GenerationHabits } from "../src/index";
import { type RotationTemplate } from "../src/schema";
import { SpellFixtureSchema, templateSchemaWithSpellData } from "../src/spell-data";

const BUILD = "12.1.0.69814";
const TEMPLATE_DIR = join(import.meta.dirname, "..", "templates");
const FIXTURE_DIR = join(import.meta.dirname, "fixtures");

/** The specs M3-04 drafts. Each has a template file and a DB2 fixture. */
const DRAFTS = [
  62, 64, 71, 251, 252, 259, 260, 262, 267, 577, 253, 254, 255, 258, 261, 265, 269, 102, 103, 66,
  73, 250, 268, 104, 581,
] as const;

const MAX_LEVEL = 90;
const MID_LEVEL = 30;
const ALL_ON: GenerationHabits = { cooldowns: true, aoe: false, pet: true, autoTarget: false };

function loadRaw(specId: number): unknown {
  return JSON.parse(readFileSync(join(TEMPLATE_DIR, `${specId}.json`), "utf8"));
}

const resolver = createSpellResolver(CURRENT_GAME_VERSION);

describe.each(DRAFTS)("draft template %i", (specId) => {
  const json = loadRaw(specId);
  const fixture = SpellFixtureSchema.parse(
    JSON.parse(readFileSync(join(FIXTURE_DIR, `${specId}-${BUILD}.json`), "utf8")),
  );

  it("is a shipped draft the module loads and names after its spec", () => {
    const template = getTemplate(specId);
    expect(template, `no template for spec ${specId}`).toBeDefined();
    expect(template?.specId).toBe(specId);
    expect(template?.status).toBe("draft");
    expect(getSpec(specId), `spec ${specId} is a real spec`).toBeDefined();
    expect(fixture.specId).toBe(specId);
    expect(fixture.build).toBe(BUILD);
  });

  it("parses against the shippable schema bound to its DB2 fixture", () => {
    const result = templateSchemaWithSpellData(fixture.spells).safeParse(json);
    expect(result.success, JSON.stringify(result.error?.issues, null, 2)).toBe(true);
  });

  it("gives every line a provenance and cites a source SimC APL line", () => {
    const template = getTemplate(specId) as RotationTemplate;
    // A draft is sourced, not `verify` at the line-provenance level: every line
    // came from the APL or is an author-reasoned exclusion/note.
    for (const line of [...template.priority, ...template.aoe, ...template.cooldowns]) {
      expect(line.provenance).not.toBe("verify");
    }
    expect(template.sources.some((s) => s.startsWith("simc-apl:"))).toBe(true);
  });

  for (const level of [MAX_LEVEL, MID_LEVEL]) {
    it(`generateBundle validates clean at level ${level} (report.errors == [])`, () => {
      const template = getTemplate(specId) as RotationTemplate;
      const bundle = generateBundle({ template, level, habits: ALL_ON, resolver });
      expect(bundle, `no bundle at level ${level}`).not.toBeNull();
      const ok = bundle as Bundle;
      expect(ok.report.errors).toEqual([]);
      expect(ok.encoded.startsWith("!GSE3!")).toBe(true);
      expect(ok.encoded.startsWith("!GSE3!+")).toBe(false);
      for (const steps of Object.values(ok.report.stepCount)) {
        expect(steps).toBeGreaterThan(0);
        expect(steps).toBeLessThanOrEqual(255);
      }
    });
  }
});
