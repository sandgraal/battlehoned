import { compile, createInMemorySpellResolver, decode, type GseBlock } from "@gse/core";
import { CURRENT_GAME_VERSION, createSpellResolver } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import {
  type Bundle,
  generateBundle,
  type GenerationHabits,
  getTemplate,
  parseTemplate,
  type RotationTemplate,
} from "../src/index";

const resolver = createSpellResolver(CURRENT_GAME_VERSION);

const MAX_LEVEL = 90;

const ALL_ON: GenerationHabits = { cooldowns: true, aoe: false, pet: true, autoTarget: false };
const CD_OFF: GenerationHabits = { cooldowns: false, aoe: false, pet: true, autoTarget: false };

function template(specId: number): RotationTemplate {
  const found = getTemplate(specId);
  if (found === undefined) throw new Error(`no template for spec ${specId}`);
  return found;
}

/** Every macro string anywhere in a version's block tree, recursively. */
function macrosOf(blocks: readonly GseBlock[]): string[] {
  const out: string[] = [];
  const visit = (block: GseBlock): void => {
    for (const [key, value] of Object.entries(block)) {
      if ((key === "macro" || key === "macrotext") && typeof value === "string") out.push(value);
      if (Array.isArray(value)) value.forEach((child) => visit(child as GseBlock));
      else if (value !== null && typeof value === "object" && "Type" in (value as object)) {
        visit(value as GseBlock);
      }
    }
  };
  blocks.forEach(visit);
  return out;
}

/** Every compiled and authored line of every version, for a `/castsequence` scan. */
function allLines(bundle: Bundle): string[] {
  const lines: string[] = [];
  for (const version of Object.values(bundle.sequence.Versions)) {
    const actions = (version.Actions ?? []) as GseBlock[];
    lines.push(...macrosOf(actions));
    for (const step of compile(version)) lines.push(...step.lines);
  }
  if (bundle.stubMacro !== undefined) lines.push(bundle.stubMacro);
  return lines;
}

describe("generateBundle — shipped specs", () => {
  // Retribution (70), Fury (72) both carry an everyClick Repeat, gated cooldowns
  // and an AoE variant; Fire (63) carries a stub and no cooldowns.
  for (const specId of [70, 72, 63]) {
    describe(`spec ${specId}`, () => {
      it("produces a bundle at max level whose sequence decodes and passes the validator", () => {
        const bundle = generateBundle({
          template: template(specId),
          level: MAX_LEVEL,
          habits: ALL_ON,
          resolver,
        });
        expect(bundle).not.toBeNull();
        const ok = bundle as Bundle;

        // The gate: it round-trips through @gse/core and the validator is clean.
        expect(ok.encoded.startsWith("!GSE3!")).toBe(true);
        expect(ok.encoded.startsWith("!GSE3!+")).toBe(false);
        const decoded = decode(ok.encoded);
        expect(decoded.kind).toBe("sequence");
        expect(ok.report.errors).toEqual([]);

        // Integer keys stay integers through the codec.
        const versions = (decoded.value as { Versions: Record<string, unknown> }).Versions;
        expect(Object.keys(versions).sort()).toContain("1");

        // No Checksum is ever emitted.
        const meta = (decoded.value as { MetaData: Record<string, unknown> }).MetaData;
        expect(meta.Checksum).toBeUndefined();
        expect(meta.GSEVersion).toBe(3300);
      });

      it("never emits /castsequence anywhere in the sequence or the stub", () => {
        const bundle = generateBundle({
          template: template(specId),
          level: MAX_LEVEL,
          habits: ALL_ON,
          resolver,
        });
        for (const line of allLines(bundle as Bundle)) {
          expect(line.toLowerCase()).not.toContain("/castsequence");
        }
      });

      it("reports a compiled step count and per-block lengths for every route", () => {
        const bundle = generateBundle({
          template: template(specId),
          level: MAX_LEVEL,
          habits: ALL_ON,
          resolver,
        }) as Bundle;
        for (const key of Object.keys(bundle.sequence.Versions)) {
          const steps = bundle.report.stepCount[key] ?? -1;
          expect(steps).toBeGreaterThan(0);
          // The compiled total, exactly what compileVersion returns.
          const version = bundle.sequence.Versions[key]!;
          expect(steps).toBe(compile(version).length);
          expect(steps).toBeLessThanOrEqual(255);
          const lengths = bundle.report.blockLengths[key];
          expect(lengths).toBeDefined();
          for (const len of Object.values(lengths ?? {})) {
            expect(len).toBeLessThanOrEqual(255);
          }
        }
      });

      it("is byte-identical for identical inputs (determinism)", () => {
        const input = {
          template: template(specId),
          level: MAX_LEVEL,
          habits: ALL_ON,
          resolver,
        } as const;
        const a = generateBundle({ ...input });
        const b = generateBundle({ ...input });
        expect(a).toEqual(b);
        expect((a as Bundle).encoded).toBe((b as Bundle).encoded);
      });
    });
  }

  it("Retribution: the cooldown setting adds the gated cooldowns as Priority children (28 → 45)", () => {
    const off = generateBundle({
      template: template(70),
      level: MAX_LEVEL,
      habits: CD_OFF,
      resolver,
    }) as Bundle;
    const on = generateBundle({
      template: template(70),
      level: MAX_LEVEL,
      habits: ALL_ON,
      resolver,
    }) as Bundle;
    // 7 priority children -> 7·8/2 = 28 Priority steps; 9 with cooldowns on -> 45.
    // The compiled total adds the injected /startattack Repeat steps on top.
    const onSteps = on.report.stepCount["1"] ?? 0;
    expect(onSteps).toBeGreaterThan(off.report.stepCount["1"] ?? 0);

    // M3-03F items 1 and 2: exactly one Alt-hold latency figure in the guide,
    // and it is the compiled total (not the template's pre-M1-05 approximation).
    const altLines = on.guide.filter((line) => /hold Alt for up to \d+ clicks/i.test(line));
    expect(altLines).toHaveLength(1);
    expect(altLines[0]).toContain(`up to ${onSteps} clicks`);
  });

  it("Retribution: the AoE variant swaps the spender in place and keeps the step count", () => {
    const bundle = generateBundle({
      template: template(70),
      level: MAX_LEVEL,
      habits: ALL_ON,
      resolver,
    }) as Bundle;
    const aoe = bundle.sequence.Versions["2"];
    expect(aoe).toBeDefined();
    // Divine Storm (53385) replaces Templar's Verdict (85256) in the AoE body.
    const aoeMacros = JSON.stringify(aoe!.Actions);
    expect(aoeMacros).toContain("53385");
    expect(bundle.report.stepCount["1"]).toBe(bundle.report.stepCount["2"]);
  });

  it("Fire: emits a stub macro that /clicks the sequence, with @cursor on the ground-targeted line", () => {
    const bundle = generateBundle({
      template: template(63),
      level: MAX_LEVEL,
      habits: ALL_ON,
      resolver,
    }) as Bundle;
    expect(bundle.stubMacro).toBeDefined();
    const stub = bundle.stubMacro as string;
    expect(stub).toContain("/click AIO-63");
    expect(stub).toContain("@cursor");
    expect(stub.length).toBeLessThanOrEqual(255);
    // Fire's route has no macro-type blocks, so the /click target is valid.
    expect(bundle.report.errors).toEqual([]);
  });

  it("activation guide matches docs/MACRO_CONVENTIONS.md §5.8 on ActionButtonUseKeyDown", () => {
    const guide = (
      generateBundle({
        template: template(70),
        level: MAX_LEVEL,
        habits: ALL_ON,
        resolver,
      }) as Bundle
    ).guide.join("\n");
    // The click-rate guidance stays.
    expect(guide).toContain("Set GSE's MS Click Rate to 250 ms");
    // §5.8 item 3: default, false only for an Actionbar Override — never an
    // unconditional "turn on", and no false auto-repeat claim.
    expect(guide).toContain("Leave ActionButtonUseKeyDown at its default");
    expect(guide).toContain("Actionbar Override");
    expect(guide).not.toMatch(/turn on ActionButtonUseKeyDown/i);
    expect(guide).not.toMatch(/repeats the button/i);
  });
});

describe("generateBundle — the floor", () => {
  it("gives a character below minTemplateLevel no bundle", () => {
    for (const specId of [70, 72, 63]) {
      const floor = template(specId).minTemplateLevel ?? 10;
      expect(
        generateBundle({ template: template(specId), level: floor - 1, habits: ALL_ON, resolver }),
      ).toBeNull();
      expect(
        generateBundle({ template: template(specId), level: floor, habits: ALL_ON, resolver }),
      ).not.toBeNull();
    }
  });
});

describe("generateBundle — a mid-levelling character", () => {
  // The three shipped templates learn every body spell by their floor (level 10
  // in modern WoW), so no valid bundle for them drops a level line. This proves
  // the mid-levelling path holds together (validator clean, no /castsequence,
  // compiled counts present); the drop-and-record path is proved below on a
  // template with a body line above the floor.
  it("Retribution at level 12: sequence is valid, plain /cast body, counts present", () => {
    const bundle = generateBundle({
      template: template(70),
      level: 12,
      habits: ALL_ON,
      resolver,
    }) as Bundle;
    expect(bundle.report.errors).toEqual([]);
    for (const line of allLines(bundle)) expect(line.toLowerCase()).not.toContain("/castsequence");
    expect(bundle.report.stepCount["1"]).toBeGreaterThan(0);
    expect(bundle.report.drops).toEqual([]);
  });
});

describe("generateBundle — dropping and recording level lines above the chosen level", () => {
  // A synthetic ShippableTemplate (the documented input format) with one body
  // line above the floor, so the level filter has something to drop. Spell ids
  // are arbitrary; the resolver names two of them for the guide.
  // specId 70 is a real spec id (E_SPECID_INVALID rejects an unknown one); the
  // spell ids and levels are synthetic.
  const SYNTHETIC: unknown = {
    specId: 70,
    gameVersion: "12.1.0",
    author: "M4-02 test (synthetic)",
    sources: [],
    status: "draft",
    clickRate: 250,
    minTemplateLevel: 10,
    priority: [
      { spellId: 1001, role: "filler", provenance: "author", unlock: { kind: "level", level: 5 } },
      {
        spellId: 1002,
        role: "builder",
        provenance: "author",
        unlock: { kind: "level", level: 34 },
      },
      {
        spellId: 1003,
        role: "builder",
        provenance: "author",
        unlock: { kind: "talent", traitNodeId: 42 },
      },
    ],
  };
  const synthResolver = createInMemorySpellResolver([
    { id: 1001, name: "Low Strike", icon: 1, learnedAt: { 70: 5 } },
    { id: 1002, name: "High Strike", icon: 2, learnedAt: { 70: 34 } },
    { id: 1003, name: "Talent Strike", icon: 3 },
  ]);

  it("drops the level-34 line at level 12 and records it as 'unlocks at level 34'", () => {
    const parsed = parseTemplate(SYNTHETIC);
    const bundle = generateBundle({
      template: parsed,
      level: 12,
      habits: ALL_ON,
      resolver: synthResolver,
    }) as Bundle;
    expect(bundle).not.toBeNull();

    // The dropped line is recorded in the report.
    expect(bundle.report.drops).toEqual([
      { group: "priority", index: 1, spellId: 1002, unlockLevel: 34, label: "unlocks at level 34" },
    ]);
    // …and surfaced in the guide for the UI.
    expect(
      bundle.guide.some(
        (line) => line.includes("High Strike") && line.includes("unlocks at level 34"),
      ),
    ).toBe(true);

    // The dropped spell is not in the compiled body; the kept level line and the
    // talent line are.
    const body = JSON.stringify(bundle.sequence.Versions["1"]!.Actions);
    expect(body).not.toContain("1002");
    expect(body).toContain("1001");
    expect(body).toContain("1003");

    expect(bundle.report.errors).toEqual([]);
    for (const line of allLines(bundle)) expect(line.toLowerCase()).not.toContain("/castsequence");
  });

  it("at max level the level-34 line returns and nothing is dropped", () => {
    const parsed = parseTemplate(SYNTHETIC);
    const bundle = generateBundle({
      template: parsed,
      level: MAX_LEVEL,
      habits: ALL_ON,
      resolver: synthResolver,
    }) as Bundle;
    expect(bundle.report.drops).toEqual([]);
    expect(JSON.stringify(bundle.sequence.Versions["1"]!.Actions)).toContain("1002");
  });
});
