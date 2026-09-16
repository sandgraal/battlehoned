import { type Finding, ruleCatalogue, validate } from "@gse/core";
import { CURRENT_GAME_VERSION, createSpellResolver } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import {
  buildCritique,
  type Critique,
  critiqueText,
  critiqueToolResult,
  emptyCritique,
  findingsForPrompt,
  MAX_CRITIQUE_ITEMS,
  REPORT_CRITIQUE_TOOL,
  reportFindings,
} from "./critique";
import { findCombatStateClaims } from "./honesty";
import type { ProposalValidation } from "./proposal";
import { flawedRetSequence, loadFixture } from "./test-support";

/**
 * The critique gate (M5-03) against the live validator's report for the
 * flawed Retribution sequence: every entry the model submits is matched to a
 * real finding by rule id and location, or dropped.
 */

const resolver = createSpellResolver(CURRENT_GAME_VERSION);

function liveReport(): ProposalValidation {
  const report = validate(flawedRetSequence(), {
    gameVersion: CURRENT_GAME_VERSION,
    level: 90,
    knownSpells: resolver.knownAt(70, 90),
    source: "editor",
  });
  return {
    errors: report.errors,
    warnings: report.warnings,
    stepCount: report.stepCount,
    blockLengths: report.blockLengths,
    exportLength: report.exportLength,
  };
}

const report = liveReport();
const context = { report };
const entries = loadFixture("critique-flawed-ret-90").expectedEntries ?? [];

function ruleIds(critique: Critique): string[] {
  return critique.findings.map((entry) => entry.finding.ruleId);
}

describe("the flawed sequence trips known rules", () => {
  it("the live validator raises two errors and three warnings, all catalogue ids", () => {
    const ids = reportFindings(report).map((finding) => finding.ruleId);
    expect(ids).toEqual([
      "E_UNKNOWN_COMMAND",
      "E_TALENT_COND",
      "W_KEYPRESS_LEGACY",
      "W_SPELL_NAME",
      "W_TARGETENEMY",
    ]);
    const catalogue = new Set(ruleCatalogue().map((rule) => rule.id));
    for (const id of ids) expect(catalogue.has(id)).toBe(true);
    // Every finding carries the catalogue's own message; most carry a fix.
    for (const finding of reportFindings(report)) {
      expect(finding.message.length).toBeGreaterThan(10);
    }
  });
});

describe("buildCritique", () => {
  it("grounds a complete, exact submission: every finding explained, nothing unsupported", () => {
    const critique = buildCritique({ summary: "Five findings.", findings: entries }, context);
    expect(critique.status).toBe("grounded");
    expect(critique.applied).toBe(false);
    expect(critique.summary).toBe("Five findings.");
    expect(critique.unsupported).toEqual([]);
    expect(critique.reasons).toEqual([]);
    // The findings are exactly the validator's, verbatim and in report order.
    expect(critique.findings.map((entry) => entry.finding)).toEqual(reportFindings(report));
    for (const entry of critique.findings) {
      expect(entry.explanation).not.toBeNull();
      expect(entry.explanation?.why.length).toBeGreaterThan(0);
      expect(entry.explanation?.fix.length).toBeGreaterThan(0);
    }
    expect(findCombatStateClaims(critiqueText(critique))).toEqual([]);
  });

  it("drops a rule the validator did not raise, a rule outside the catalogue, and a wrong location", () => {
    const critique = buildCritique(
      {
        summary: "s",
        findings: [
          ...entries,
          { ruleId: "E_STEPS_255", versionKey: 1, why: "too many steps", fix: "shorten" },
          { ruleId: "E_BUFF_TRACKING", why: "reacts to your buffs", fix: "add tracking" },
          { ruleId: "E_TALENT_COND", versionKey: 2, blockPath: "4", why: "v2", fix: "v2" },
          { ruleId: "W_SPELL_NAME", versionKey: 1, blockPath: "9", why: "b9", fix: "b9" },
        ],
      },
      context,
    );
    expect(critique.status).toBe("partial");
    expect(critique.unsupported).toEqual([
      { ruleId: "E_STEPS_255", reason: "not_raised_for_this_sequence" },
      { ruleId: null, reason: "not_in_catalogue" },
      { ruleId: "E_TALENT_COND", reason: "location_does_not_match" },
      { ruleId: "W_SPELL_NAME", reason: "location_does_not_match" },
    ]);
    // The findings list is still exactly the validator's; the dropped text is gone.
    expect(ruleIds(critique)).toEqual(reportFindings(report).map((f) => f.ruleId));
    const serialised = JSON.stringify(critique);
    expect(serialised).not.toContain("E_BUFF_TRACKING");
    expect(serialised).not.toContain("reacts to your buffs");
    expect(serialised).not.toContain("too many steps");
    // The grounded entries still attached; the wrong-location ones did not overwrite them.
    const talent = critique.findings.find((entry) => entry.finding.ruleId === "E_TALENT_COND");
    expect(talent?.explanation?.why).not.toBe("v2");
    const name = critique.findings.find((entry) => entry.finding.ruleId === "W_SPELL_NAME");
    expect(name?.explanation?.why).not.toBe("b9");
    expect(findCombatStateClaims(critiqueText(critique))).toEqual([]);
  });

  it("an entry without a location explains every finding of that rule; a partial submission is partial", () => {
    const critique = buildCritique(
      { summary: "", findings: [{ ruleId: "E_UNKNOWN_COMMAND", why: "w", fix: "f" }] },
      context,
    );
    expect(critique.status).toBe("partial");
    expect(critique.unsupported).toEqual([]);
    const explained = critique.findings.filter((entry) => entry.explanation !== null);
    expect(explained.map((entry) => entry.finding.ruleId)).toEqual(["E_UNKNOWN_COMMAND"]);
    expect(explained[0]?.explanation).toEqual({ why: "w", fix: "f" });
  });

  it("rejects a malformed argument as data, with value-free reasons and the findings intact", () => {
    for (const raw of [
      "not an object",
      null,
      { summary: { $gt: 0 }, findings: "not-an-array" },
      { summary: "${process.env.ANTHROPIC_API_KEY}", findings: [{ ruleId: { $ne: null } }] },
      { summary: "s", findings: [{ ruleId: "E_TALENT_COND", why: "w" }] },
      {
        summary: "s",
        findings: Array.from({ length: MAX_CRITIQUE_ITEMS + 1 }, () => ({
          ruleId: "E_TALENT_COND",
          why: "w",
          fix: "f",
        })),
      },
    ]) {
      const critique = buildCritique(raw, context);
      expect(critique.status).toBe("rejected");
      expect(critique.applied).toBe(false);
      expect(critique.reasons.length).toBeGreaterThan(0);
      expect(critique.reasons.join(" ")).not.toContain("ANTHROPIC_API_KEY");
      expect(critique.reasons.join(" ")).not.toContain("$gt");
      expect(ruleIds(critique)).toEqual(reportFindings(report).map((f) => f.ruleId));
      for (const entry of critique.findings) expect(entry.explanation).toBeNull();
    }
  });

  it("ignores an own __proto__ key on an entry and never pollutes Object.prototype", () => {
    const raw = JSON.parse(
      '{"summary":"s","findings":[{"ruleId":"E_TALENT_COND","versionKey":1,"blockPath":"4","why":"w","fix":"f","__proto__":{"polluted":true}}],"__proto__":{"polluted":true}}',
    ) as unknown;
    const critique = buildCritique(raw, context);
    expect(critique.status).toBe("partial");
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty("polluted");
    expect(JSON.stringify(critique)).not.toContain("polluted");
  });

  it("with a clean report, any entry is unsupported and an empty submission is grounded", () => {
    const clean: ProposalValidation = { ...report, errors: [], warnings: [] };
    const none = buildCritique({ summary: "Nothing to fix.", findings: [] }, { report: clean });
    expect(none.status).toBe("grounded");
    expect(none.findings).toEqual([]);
    const invented = buildCritique(
      { summary: "", findings: [{ ruleId: "E_TALENT_COND", why: "w", fix: "f" }] },
      { report: clean },
    );
    expect(invented.status).toBe("partial");
    expect(invented.unsupported).toEqual([
      { ruleId: "E_TALENT_COND", reason: "not_raised_for_this_sequence" },
    ]);
  });
});

describe("critiqueToolResult", () => {
  it("tells the model what was unsupported and what is still unexplained, as an error", () => {
    const critique = buildCritique(
      {
        summary: "",
        findings: [
          { ruleId: "E_UNKNOWN_COMMAND", why: "w", fix: "f" },
          { ruleId: "E_NOT_A_RULE", why: "w", fix: "f" },
        ],
      },
      context,
    );
    const result = critiqueToolResult(critique);
    expect(result.isError).toBe(true);
    const body = JSON.parse(result.content) as {
      status: string;
      unsupported: unknown[];
      unexplained: Finding[];
    };
    expect(body.status).toBe("unsupported_entries");
    expect(body.unsupported).toEqual([{ ruleId: null, reason: "not_in_catalogue" }]);
    expect(body.unexplained.map((f) => f.ruleId)).toEqual([
      "E_TALENT_COND",
      "W_KEYPRESS_LEGACY",
      "W_SPELL_NAME",
      "W_TARGETENEMY",
    ]);
    expect(result.content).not.toContain("E_NOT_A_RULE");
  });

  it("reports grounded and partial submissions without an error, and a rejection with reasons", () => {
    const grounded = critiqueToolResult(buildCritique({ summary: "", findings: entries }, context));
    expect(grounded.isError).toBe(false);
    expect(JSON.parse(grounded.content)).toMatchObject({ status: "grounded", unexplained: [] });

    const partial = critiqueToolResult(
      buildCritique(
        { summary: "", findings: [{ ruleId: "W_TARGETENEMY", why: "w", fix: "f" }] },
        context,
      ),
    );
    expect(partial.isError).toBe(false);
    expect((JSON.parse(partial.content) as { unexplained: unknown[] }).unexplained).toHaveLength(4);

    const rejected = critiqueToolResult(buildCritique("nope", context));
    expect(rejected.isError).toBe(true);
    expect(JSON.parse(rejected.content)).toMatchObject({ status: "rejected" });
  });
});

describe("findingsForPrompt", () => {
  it("lists every validator finding with its id, severity, location and the catalogue's message and fix", () => {
    const text = findingsForPrompt(report);
    expect(text).toContain('1. E_UNKNOWN_COMMAND (error) at versionKey 1, blockPath "3"');
    expect(text).toContain(
      '3. W_KEYPRESS_LEGACY (warning) at versionKey 1, path "Versions.1.KeyPress"',
    );
    for (const finding of reportFindings(report)) {
      expect(text).toContain(`validator: ${finding.message}`);
      if (finding.fix !== undefined) expect(text).toContain(`validator fix: ${finding.fix}`);
    }
    expect(findCombatStateClaims(text)).toEqual([]);
  });

  it("says so when the validator raised nothing", () => {
    expect(findingsForPrompt({ ...report, errors: [], warnings: [] })).toContain("(none");
  });
});

describe("emptyCritique and the tool definition", () => {
  it("emptyCritique carries the validator's findings with no explanation", () => {
    const critique = emptyCritique(report);
    expect(critique.status).toBe("partial");
    expect(ruleIds(critique)).toEqual(reportFindings(report).map((f) => f.ruleId));
    for (const entry of critique.findings) expect(entry.explanation).toBeNull();
    expect(critiqueText(critique)).toBe("");
  });

  it("report_critique has a JSON schema, requires the entry fields, and makes no combat-state claim", () => {
    expect(REPORT_CRITIQUE_TOOL.name).toBe("report_critique");
    expect(REPORT_CRITIQUE_TOOL.input_schema["required"]).toEqual(["summary", "findings"]);
    expect(findCombatStateClaims(REPORT_CRITIQUE_TOOL.description)).toEqual([]);
    expect(REPORT_CRITIQUE_TOOL.description).toContain("not a proposal");
  });
});
