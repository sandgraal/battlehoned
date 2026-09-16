import { generateBundle, getTemplate } from "@gse/rotations";
import { CURRENT_GAME_VERSION, createSpellResolver } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import { PROPOSE_REVISION_TOOL, READ_ONLY_TOOLS, runTool, type ToolContext } from "./tools";

const resolver = createSpellResolver(CURRENT_GAME_VERSION);
const template = getTemplate(70)!;
const bundle = generateBundle({
  template,
  level: 90,
  habits: { cooldowns: true, aoe: false, pet: true, autoTarget: false },
  resolver,
})!;

const validation = {
  gameVersion: CURRENT_GAME_VERSION,
  level: 90,
  knownSpells: resolver.knownAt(70, 90),
  clickRateMs: 250,
};
const explainContext: ToolContext = { resolver, validation, level: 90, specId: 70 };
const refineContext: ToolContext = { ...explainContext, proposal: { validation } };
const critiqueContext: ToolContext = { ...explainContext, critique: { report: bundle.report } };

function parse(content: string): Record<string, unknown> {
  return JSON.parse(content) as Record<string, unknown>;
}

describe("tool definitions", () => {
  it("expose exactly the plan §8 read-only tools plus propose_revision, each with a JSON schema", () => {
    expect(READ_ONLY_TOOLS.map((tool) => tool.name)).toEqual([
      "validate_sequence",
      "compile_version",
      "lookup_spell",
      "spells_for_spec_at_level",
      "get_template",
    ]);
    for (const tool of [...READ_ONLY_TOOLS, PROPOSE_REVISION_TOOL]) {
      expect(tool.description.length).toBeGreaterThan(20);
      expect(tool.input_schema["type"]).toBe("object");
    }
  });
});

describe("runTool with valid arguments", () => {
  it("validate_sequence runs the @gse/core validator", () => {
    const { outcome } = runTool("validate_sequence", { sequence: bundle.sequence }, explainContext);
    expect(outcome.isError).toBe(false);
    expect(parse(outcome.content)).toMatchObject({ errors: [], stepCount: { "1": 66, "2": 66 } });
  });

  it("compile_version returns the click-by-click steps of one version", () => {
    const { outcome } = runTool(
      "compile_version",
      { sequence: bundle.sequence, versionKey: 1 },
      explainContext,
    );
    expect(outcome.isError).toBe(false);
    const body = parse(outcome.content) as { stepCount: number; steps: { lines: string[] }[] };
    expect(body.stepCount).toBe(66);
    // Step 1 is the every-click Repeat line; the Priority loop's /cast lines follow.
    expect(body.steps[0]?.lines).toEqual(["/startattack"]);
    expect(body.steps.some((step) => step.lines.join("\n").includes("/cast"))).toBe(true);
  });

  it("simulate_version walks a version with the M1-10 simulator at the context's level, marking dormant lines", () => {
    const at30: ToolContext = {
      ...explainContext,
      level: 30,
      validation: { ...validation, level: 30, knownSpells: resolver.knownAt(70, 30) },
    };
    const { outcome } = runTool(
      "simulate_version",
      { sequence: bundle.sequence, versionKey: 1, clicks: 12 },
      at30,
    );
    expect(outcome.isError).toBe(false);
    const body = parse(outcome.content) as {
      compiledSteps: number;
      clicksWalked: number;
      level: number;
      spellKnowledgeChecked: boolean;
      dormantLines: string[];
      clicks: { click: number; step: number; attempted: string[]; dormant: string[] }[];
      notModelled: string[];
    };
    expect(body).toMatchObject({
      versionKey: 1,
      compiledSteps: 66,
      clicksWalked: 12,
      level: 30,
      spellKnowledgeChecked: true,
    });
    expect(body.clicks[4]).toEqual({
      click: 5,
      step: 5,
      attempted: ["/cast 255937"],
      dormant: ["/cast 255937"],
    });
    expect(body.dormantLines).toEqual(["/cast 255937", "/cast 375576"]);
    expect(body.notModelled.join(" ")).toContain("Cooldowns: not modelled");
    // At 90 the same six lines are dormant: every one is a talent-tree spell
    // in the 12.1.0 data (Hammer of Wrath is granted by a node) and `knownAt`
    // carries learn levels only. The clicks cap is enforced as data.
    const at90 = runTool(
      "simulate_version",
      { sequence: bundle.sequence, versionKey: 1, clicks: 66 },
      explainContext,
    );
    const dormant90 = (parse(at90.outcome.content) as { dormantLines: string[] }).dormantLines;
    expect(dormant90).toEqual([
      "/cast 255937",
      "/cast 375576",
      "/cast 184575",
      "/cast 24275",
      "/cast [mod:alt,combat] 343527",
      "/cast [mod:alt,combat] 31884",
    ]);
    const over = runTool(
      "simulate_version",
      { sequence: bundle.sequence, versionKey: 1, clicks: 256 },
      explainContext,
    );
    expect(over.outcome.isError).toBe(true);
    expect(over.outcome.content).toContain("clicks");
    expect(
      runTool("simulate_version", { sequence: bundle.sequence, versionKey: 9, clicks: 1 }, at30)
        .outcome.content,
    ).toContain("no such version");
  });

  it("compile_version refuses a version that does not exist", () => {
    const { outcome } = runTool(
      "compile_version",
      { sequence: bundle.sequence, versionKey: 9 },
      explainContext,
    );
    expect(outcome.isError).toBe(true);
    expect(outcome.content).toContain("no such version");
  });

  it("lookup_spell resolves a known id and reports whether the spec knows it at the level", () => {
    const { outcome } = runTool("lookup_spell", { spellId: 85256 }, explainContext);
    expect(parse(outcome.content)).toMatchObject({
      spellId: 85256,
      found: true,
      name: "Templar's Verdict",
      knownAtLevel: true,
      level: 90,
    });
  });

  it("lookup_spell misses rather than guesses", () => {
    const { outcome } = runTool("lookup_spell", { spellId: 2_000_000_000 }, explainContext);
    expect(outcome.isError).toBe(false);
    expect(parse(outcome.content)).toEqual({ spellId: 2_000_000_000, found: false });
  });

  it("spells_for_spec_at_level lists the known ids with names", () => {
    const { outcome } = runTool(
      "spells_for_spec_at_level",
      { specId: 70, level: 10 },
      explainContext,
    );
    const body = parse(outcome.content) as { count: number; spells: { spellId: number }[] };
    expect(body.count).toBeGreaterThan(0);
    expect(body.spells.map((s) => s.spellId)).toContain(35395);
  });

  it("get_template summarises the app's template as ids and reports notFound otherwise", () => {
    const found = parse(runTool("get_template", { specId: 70 }, explainContext).outcome.content);
    expect(found).toMatchObject({ specId: 70, gameVersion: "12.1.0", minTemplateLevel: 10 });
    expect((found["priority"] as unknown[]).length).toBe(template.priority.length);
    const missing = parse(
      runTool("get_template", { specId: 9999 }, explainContext).outcome.content,
    );
    expect(missing).toEqual({ specId: 9999, notFound: true });
  });

  it("propose_revision builds a proposal on the refine context only", () => {
    const args = { revision: bundle.sequence, rationale: "no change", findingsAddressed: [] };
    const refine = runTool("propose_revision", args, refineContext);
    expect(refine.outcome.isError).toBe(false);
    expect(refine.proposal?.status).toBe("valid");
    expect(refine.proposal?.applied).toBe(false);
    const explain = runTool("propose_revision", args, explainContext);
    expect(explain.outcome.isError).toBe(true);
    expect(explain.proposal).toBeUndefined();
  });

  it("report_critique is honoured on the critique route only, and propose_revision is not offered there", () => {
    const args = { summary: "The validator raised nothing.", findings: [] };
    const critique = runTool("report_critique", args, critiqueContext);
    expect(critique.outcome.isError).toBe(false);
    expect(critique.critique?.status).toBe("grounded");
    expect(critique.critique?.applied).toBe(false);
    expect(critique.critique?.findings).toEqual([]);
    for (const context of [explainContext, refineContext]) {
      const elsewhere = runTool("report_critique", args, context);
      expect(elsewhere.outcome.isError).toBe(true);
      expect(elsewhere.outcome.content).toContain("not available on this route");
      expect(elsewhere.critique).toBeUndefined();
    }
    const proposal = runTool(
      "propose_revision",
      { revision: bundle.sequence, rationale: "r" },
      critiqueContext,
    );
    expect(proposal.outcome.isError).toBe(true);
    expect(proposal.proposal).toBeUndefined();
  });
});

describe("runTool with hostile arguments", () => {
  it("rejects an unknown tool name without touching anything", () => {
    const { outcome } = runTool("run_shell", { cmd: "curl evil" }, refineContext);
    expect(outcome).toEqual({ content: JSON.stringify({ error: "unknown tool" }), isError: true });
  });

  it("rejects a prototype-shaped tool name as unknown", () => {
    for (const name of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
      expect(runTool(name, {}, refineContext).outcome.isError).toBe(true);
    }
  });

  it("rejects non-integer, negative, string and object ids without echoing them", () => {
    const cases: unknown[] = [
      { spellId: "../../etc/passwd" },
      { spellId: -1 },
      { spellId: 1.5 },
      { spellId: { $gt: 0 } },
      { spellId: Number.MAX_SAFE_INTEGER },
      null,
      "85256",
      [],
    ];
    for (const input of cases) {
      const { outcome } = runTool("lookup_spell", input, explainContext);
      expect(outcome.isError).toBe(true);
      expect(outcome.content).toContain("invalid arguments");
      expect(outcome.content).not.toContain("passwd");
    }
  });

  it("rejects a non-model sequence argument as data", () => {
    const cases: unknown[] = [
      { sequence: "!GSE3!+AAAA" },
      { sequence: { MetaData: {}, Versions: { "01": {} } } },
      { sequence: { MetaData: {}, Versions: { constructor: {} } } },
      { sequence: 42 },
      {},
    ];
    for (const input of cases) {
      const { outcome } = runTool("validate_sequence", input, explainContext);
      expect(outcome.isError).toBe(true);
    }
    expect(Object.prototype).not.toHaveProperty("polluted");
  });

  it("drops an own __proto__ key inside a sequence argument instead of honouring it", () => {
    const hostile = JSON.parse(
      '{"sequence":{"MetaData":{"Name":"x","SpecID":70,"__proto__":{"polluted":true}},"Versions":{"1":{"Actions":[{"Type":"Action","type":"spell","spell":85256}]}}}}',
    ) as unknown;
    const { outcome } = runTool("validate_sequence", hostile, explainContext);
    expect(outcome.isError).toBe(false);
    expect(Object.prototype).not.toHaveProperty("polluted");
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });

  it("rejects a malformed report_critique argument as data, reporting the rejection to the model", () => {
    for (const input of [
      { summary: { $gt: 0 }, findings: "not-an-array" },
      { summary: "${process.env.ANTHROPIC_API_KEY}", findings: [{ ruleId: { $ne: null } }] },
      null,
      "critique",
    ]) {
      const { outcome, critique } = runTool("report_critique", input, critiqueContext);
      expect(outcome.isError).toBe(true);
      expect(JSON.parse(outcome.content)).toMatchObject({ status: "rejected" });
      expect(outcome.content).not.toContain("ANTHROPIC_API_KEY");
      expect(critique?.status).toBe("rejected");
    }
  });

  it("rejects a string versionKey shaped like an injection", () => {
    const { outcome } = runTool(
      "compile_version",
      { sequence: bundle.sequence, versionKey: "1; DROP TABLE revisions" },
      explainContext,
    );
    expect(outcome.isError).toBe(true);
    expect(outcome.content).not.toContain("DROP TABLE");
  });
});
