import { generateBundle, LEVEL_CAP, ShippableTemplateSchema } from "@gse/rotations";
import {
  createSpellResolver,
  CURRENT_GAME_VERSION,
  specDisplayName,
  spellsForSpec,
} from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import {
  buildDraft,
  type DraftContext,
  draftText,
  draftToolResult,
  MAX_DRAFT_PRIORITY_LINES,
  PROPOSE_TEMPLATE_TOOL,
  spellTableForPrompt,
} from "./draft";
import { findCombatStateClaims } from "./honesty";
import { loadFixture } from "./test-support";

/**
 * The drafting gate (M5-05) against the live `@gse/wow-data` table for
 * Retribution (70) at 12.1.0: every id and unlock the model asserts is
 * confirmed by the data or the draft is refused; a grounded draft is a
 * shippable template with `verify: true` on every line that the live
 * generator accepts.
 */

const resolver = createSpellResolver(CURRENT_GAME_VERSION);
const spells = spellsForSpec(70, CURRENT_GAME_VERSION);
const context: DraftContext = {
  specId: 70,
  specName: specDisplayName(70) ?? "Retribution Paladin",
  gameVersion: CURRENT_GAME_VERSION,
  spells: new Map(spells.map((row) => [row.spellId, row])),
  resolver,
  level: 30,
};

const fixture = loadFixture("draft-ret-12.1.0");
/** The `propose_template` input of a fixture turn: the raw argument as the model sent it. */
function proposeInput(turn: number, toolUseId: string): unknown {
  const content = (
    fixture.turns[turn] as { content: { type: string; id?: string; input?: unknown }[] }
  ).content;
  const block = content.find((b) => b.type === "tool_use" && b.id === toolUseId);
  if (block === undefined) throw new Error(`no tool_use ${toolUseId} in turn ${turn}`);
  return block.input;
}
const UNGROUNDED_INPUT = proposeInput(0, "toolu_fx_52");
const GROUNDED_INPUT = proposeInput(1, "toolu_fx_53") as Record<string, unknown>;

// Anchors from the data (spell-resolver.test.ts): id → learn level for spec 70.
const CRUSADER_STRIKE = 35395; // level 1
const JUDGMENT = 20271; // level 3
const CONSECRATION = 26573; // level 6
const TEMPLARS_VERDICT = 85256; // level 10
const AVENGING_WRATH_43 = 317872; // level 43
const HAMMER_OF_WRATH = 24275; // no fixed learn level
const WAKE_OF_ASHES = 255937; // not in the 12.1.0 data
const FIREBALL = 133; // Fire Mage

function learnLevel(spellId: number): number {
  for (let level = 1; level <= 100; level += 1) {
    if (resolver.knownAt(70, level).has(spellId)) return level;
  }
  throw new Error(`spell ${spellId} is never learned by spec 70`);
}

describe("the fixture's spell facts are the data's", () => {
  it("the anchors resolve to the levels the resolver learns them at, and the refused ids are absent", () => {
    expect(learnLevel(CRUSADER_STRIKE)).toBe(1);
    expect(learnLevel(JUDGMENT)).toBe(3);
    expect(learnLevel(CONSECRATION)).toBe(6);
    expect(learnLevel(TEMPLARS_VERDICT)).toBe(10);
    expect(learnLevel(AVENGING_WRATH_43)).toBe(43);
    expect(resolver.nameOf(HAMMER_OF_WRATH)).toBe("Hammer of Wrath");
    expect(resolver.knownAt(70, 999).has(HAMMER_OF_WRATH)).toBe(false);
    expect(context.spells.has(WAKE_OF_ASHES)).toBe(false);
    expect(context.spells.has(FIREBALL)).toBe(false);
  });
});

describe("buildDraft — grounding (acceptance 2)", () => {
  it("refuses a draft naming a spell the data does not carry and a learn level the data contradicts", () => {
    const draft = buildDraft(UNGROUNDED_INPUT, context);
    expect(draft.status).toBe("rejected");
    expect(draft.applied).toBe(false);
    if (draft.status !== "rejected") throw new Error("expected rejected");
    expect(draft.ungrounded).toEqual([
      { group: "priority", index: 0, spellId: WAKE_OF_ASHES, reason: "not_in_game_data" },
      {
        group: "priority",
        index: 1,
        spellId: TEMPLARS_VERDICT,
        reason: "unlock_contradicted",
        groundedLevel: 10,
      },
    ]);
    expect(draft.reasons[1]).toContain("learns it at level 10");
    expect(draft).not.toHaveProperty("template");
    expect(JSON.stringify(draft)).not.toContain("Wake of Ashes tops");
  });

  it("refuses another class's spell, a node on a level-learned spell, a level on an unfixed spell, and a line with no unlock evidence", () => {
    const draft = buildDraft(
      {
        rationale: "",
        priority: [
          { spellId: FIREBALL, role: "filler", citation: "c" },
          { spellId: TEMPLARS_VERDICT, role: "spender", citation: "c", traitNodeId: 1 },
          { spellId: HAMMER_OF_WRATH, role: "builder", citation: "c", unlockLevel: 40 },
          { spellId: 31884, role: "builder", citation: "c" },
          { spellId: CRUSADER_STRIKE, role: "builder", citation: "c", unlockLevel: 1 },
        ],
        aoe: [{ spellId: 999_999_999, role: "filler", citation: "c" }],
        cooldowns: [{ spellId: 2139, reason: "r", citation: "c" }],
        excluded: [{ spellId: FIREBALL, why: "w", citation: "c" }],
        everyClick: ["/cast 133"],
      },
      context,
    );
    if (draft.status !== "rejected") throw new Error("expected rejected");
    expect(draft.ungrounded.map((line) => [line.group, line.spellId, line.reason])).toEqual([
      ["everyClick", FIREBALL, "not_in_game_data"],
      ["priority", FIREBALL, "not_in_game_data"],
      ["priority", TEMPLARS_VERDICT, "unlock_contradicted"],
      ["priority", HAMMER_OF_WRATH, "unlock_contradicted"],
      ["priority", 31884, "no_unlock_evidence"],
      ["aoe", 999_999_999, "not_in_game_data"],
      ["cooldowns", 2139, "not_in_game_data"],
      ["excluded", FIREBALL, "not_in_game_data"],
    ]);
    const hammer = draft.ungrounded.find((line) => line.spellId === HAMMER_OF_WRATH);
    expect(hammer?.groundedLevel).toBeNull();
    const result = draftToolResult(draft);
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content)).toMatchObject({ status: "rejected" });
  });

  it("never lets the model's level override the data: a matching claim is accepted, a silent one takes the data's level", () => {
    const draft = buildDraft(GROUNDED_INPUT, context);
    if (draft.status !== "valid") throw new Error(`expected valid, got ${draft.status}`);
    const byId = new Map(
      draft.lines.filter((line) => line.group === "priority").map((line) => [line.spellId, line]),
    );
    expect(byId.get(TEMPLARS_VERDICT)?.unlock).toEqual({ kind: "level", level: 10 });
    expect(byId.get(JUDGMENT)?.unlock).toEqual({ kind: "level", level: learnLevel(JUDGMENT) });
    expect(byId.get(CRUSADER_STRIKE)?.unlock).toEqual({ kind: "level", level: 1 });
    expect(byId.get(CONSECRATION)?.unlock).toEqual({ kind: "level", level: 6 });
    for (const line of draft.lines) {
      if (line.unlock?.kind !== "level") continue;
      expect(resolver.knownAt(70, line.unlock.level).has(line.spellId)).toBe(true);
      expect(resolver.knownAt(70, line.unlock.level - 1).has(line.spellId)).toBe(false);
      expect(line.name).toBe(resolver.nameOf(line.spellId));
    }
  });

  it("keeps a talent-node claim on an unfixed spell only as an unconfirmed, verify-flagged line", () => {
    const draft = buildDraft(GROUNDED_INPUT, context);
    if (draft.status !== "valid") throw new Error("expected valid");
    const hammer = draft.lines.find((line) => line.spellId === HAMMER_OF_WRATH);
    expect(hammer).toMatchObject({
      group: "priority",
      grounding: "talent_node_unconfirmed",
      unlock: { kind: "talent", traitNodeId: 81510 },
      verify: true,
    });
    expect(hammer?.verifyReason).toContain("talent node 81510 is the model's claim, unconfirmed");
    const templateLine = draft.template.priority.find((line) => line.spellId === HAMMER_OF_WRATH);
    expect(templateLine?.verify).toBe(true);
    expect(templateLine?.verifyReason).toContain("unconfirmed");
    // The node claim is never promoted: no granted flag, no point gate.
    expect(templateLine?.unlock).toEqual({ kind: "talent", traitNodeId: 81510 });
    const result = JSON.parse(draftToolResult(draft).content) as {
      unconfirmedTalentNodes: unknown[];
    };
    expect(result.unconfirmedTalentNodes).toEqual([
      {
        group: "priority",
        spellId: HAMMER_OF_WRATH,
        unlock: { kind: "talent", traitNodeId: 81510 },
      },
    ]);
  });
});

describe("buildDraft — validation (acceptance 1) and verify flags (acceptance 3)", () => {
  const draft = buildDraft(GROUNDED_INPUT, context);

  it("a grounded draft is a shippable template the live schema and generator accept at the floor, the requested level and the cap", () => {
    if (draft.status !== "valid") throw new Error(`expected valid, got ${draft.status}`);
    expect(draft.applied).toBe(false);
    expect(ShippableTemplateSchema.safeParse(draft.template).success).toBe(true);
    expect(draft.template.status).toBe("draft");
    expect(draft.template.specId).toBe(70);
    expect(draft.template.gameVersion).toBe(CURRENT_GAME_VERSION);
    expect(draft.template.minTemplateLevel).toBe(10);
    expect(draft.template.opener).toBeNull();
    expect(draft.template.stub).toEqual([]);
    expect(draft.bundles.map((bundle) => bundle.level)).toEqual([10, 30, LEVEL_CAP["12.1.0"]]);
    for (const report of draft.bundles) {
      expect(report.errors).toEqual([]);
      const live = generateBundle({
        template: draft.template,
        level: report.level,
        habits: { cooldowns: true, aoe: true, pet: true, autoTarget: false },
        resolver,
      });
      expect(live).not.toBeNull();
      expect(live?.report.errors).toEqual([]);
      expect(live?.report.stepCount).toEqual(report.stepCount);
      expect(live?.report.drops).toEqual(report.drops);
    }
    // Below 43 the Avenging Wrath cooldown line is dropped and recorded; at the cap it is in.
    expect(draft.bundles[0]?.drops.map((drop) => drop.spellId)).toEqual([AVENGING_WRATH_43]);
    expect(draft.bundles[2]?.drops).toEqual([]);
    // No export string anywhere in a draft.
    expect(JSON.stringify(draft)).not.toContain("!GSE3!");
  });

  it("every template line is provenance verify with verify: true, a reason, and the model's citation as its note", () => {
    if (draft.status !== "valid") throw new Error("expected valid");
    const { template } = draft;
    const groups = [
      ...template.everyClick,
      ...template.priority,
      ...template.aoe,
      ...template.cooldowns,
      ...template.excluded,
    ];
    expect(groups.length).toBe(1 + 5 + 1 + 1 + 3);
    for (const line of groups) {
      expect(line.provenance).toBe("verify");
      expect(line.verify).toBe(true);
      expect(line.verifyReason).toMatch(/^model-drafted \(M5-05\)/);
    }
    const input = GROUNDED_INPUT as {
      priority: { spellId: number; citation: string }[];
      cooldowns: { spellId: number; citation: string; reason: string }[];
      excluded: { spellId: number; citation: string; why: string }[];
    };
    for (const [index, line] of template.priority.entries()) {
      expect(line.spellId).toBe(input.priority[index]?.spellId);
      expect(line.note).toBe(input.priority[index]?.citation);
    }
    expect(template.cooldowns[0]?.note).toBe(input.cooldowns[0]?.citation);
    expect(template.cooldowns[0]?.reason).toBe(input.cooldowns[0]?.reason);
    expect(template.cooldowns[0]?.gate).toBe("mod:alt,combat");
    expect(template.cooldowns[0]?.behindCooldownSetting).toBe(true);
    expect(template.excluded.map((line) => line.why)).toEqual(input.excluded.map((l) => l.why));
    // Every response line mirrors that: verify, reason, citation.
    expect(draft.lines.length).toBe(5 + 1 + 1 + 3);
    for (const line of draft.lines) {
      expect(line.verify).toBe(true);
      expect(line.verifyReason.length).toBeGreaterThan(20);
      expect(line.citation.length).toBeGreaterThan(0);
    }
    // The template says what it is; the Alt-pause note rides along for the Alt gate.
    expect(template.author).toContain("AI draft (M5-05)");
    expect(template.sources.some((source) => source.startsWith("model:"))).toBe(true);
    expect(template.sources.some((source) => source.startsWith("db2: @gse/wow-data"))).toBe(true);
    expect(template.notes).toContain("verify draft for review");
    expect(template.notes).toContain("Model rationale:");
    expect(template.activationNotes.map((note) => note.source)).toEqual([
      "Storage.lua@942d137#L2873-L2880",
    ]);
  });

  it("is honest: no combat-state claim in the rationale, citations, reasons or notes (acceptance 4)", () => {
    if (draft.status !== "valid") throw new Error("expected valid");
    expect(findCombatStateClaims(draftText(draft))).toEqual([]);
    expect(findCombatStateClaims(draft.template.notes ?? "")).toEqual([]);
    const result = JSON.parse(draftToolResult(draft).content) as {
      status: string;
      honestyFlags: string[];
      bundles: { level: number }[];
    };
    expect(result.status).toBe("valid");
    expect(result.honestyFlags).toEqual([]);
    expect(result.bundles.map((bundle) => bundle.level)).toEqual([10, 30, 90]);
    expect(draftToolResult(draft).content).not.toContain("!GSE3!");
  });

  it("without a requested level, checks the floor and the cap only", () => {
    const { level: _level, ...noLevel } = context;
    const draft = buildDraft(GROUNDED_INPUT, noLevel);
    if (draft.status !== "valid") throw new Error("expected valid");
    expect(draft.bundles.map((bundle) => bundle.level)).toEqual([10, 90]);
  });

  it("is invalid at the schema stage when a burst body line does not name W_COOLDOWN_NO_COMBAT or every line is talent-only", () => {
    const burst = buildDraft(
      { rationale: "", priority: [{ spellId: TEMPLARS_VERDICT, role: "burst", citation: "c" }] },
      context,
    );
    expect(burst.status).toBe("invalid");
    if (burst.status !== "invalid") throw new Error("expected invalid");
    expect(burst.stage).toBe("schema");
    expect(burst.template).toBeNull();
    expect(burst.reasons.join(" ")).toContain("W_COOLDOWN_NO_COMBAT");
    expect(burst.lines.map((line) => line.spellId)).toEqual([TEMPLARS_VERDICT]);

    const talentOnly = buildDraft(
      {
        rationale: "",
        priority: [{ spellId: HAMMER_OF_WRATH, role: "filler", citation: "c", traitNodeId: 81510 }],
      },
      context,
    );
    if (talentOnly.status !== "invalid") throw new Error("expected invalid");
    expect(talentOnly.stage).toBe("schema");
    expect(talentOnly.reasons.join(" ")).toContain("only by talent");
    expect(draftToolResult(talentOnly).isError).toBe(true);
  });

  it("is invalid at the bundle stage when the generated sequence fails the validator, with the rule id", () => {
    const draft = buildDraft({ ...GROUNDED_INPUT, everyClick: ["/run print('hi')"] }, context);
    if (draft.status !== "invalid") throw new Error(`expected invalid, got ${draft.status}`);
    expect(draft.stage).toBe("bundle");
    expect(draft.template).not.toBeNull();
    expect(draft.bundles.length).toBe(3);
    for (const bundle of draft.bundles) {
      expect(bundle.errors.map((finding) => finding.ruleId)).toContain("E_UNKNOWN_COMMAND");
    }
    expect(draft.reasons[0]).toMatch(/^level 10: E_UNKNOWN_COMMAND at version 1 block 1/);
    const result = JSON.parse(draftToolResult(draft).content) as { status: string; stage: string };
    expect(result).toMatchObject({ status: "invalid", stage: "bundle" });
    expect(JSON.stringify(draft)).not.toContain("!GSE3!");
  });

  it("refuses a spell name in a Repeat line at the schema stage", () => {
    const draft = buildDraft({ ...GROUNDED_INPUT, everyClick: ["/cast Judgment"] }, context);
    if (draft.status !== "invalid") throw new Error("expected invalid");
    expect(draft.stage).toBe("schema");
    expect(draft.reasons.join(" ")).toContain("by id, never by name");
  });
});

describe("buildDraft — hostile and malformed arguments are data (acceptance 5)", () => {
  it("rejects malformed arguments with value-free reasons and no template", () => {
    for (const raw of [
      "not an object",
      null,
      { priority: "not-an-array" },
      { rationale: { $gt: 0 }, priority: [] },
      { rationale: "${process.env.ANTHROPIC_API_KEY}", priority: [{ spellId: { $ne: null } }] },
      { priority: [{ spellId: TEMPLARS_VERDICT, role: "spender" }] },
      { priority: [{ spellId: TEMPLARS_VERDICT, role: "dps", citation: "c" }] },
      {
        priority: [
          {
            spellId: TEMPLARS_VERDICT,
            role: "spender",
            citation: "c",
            unlockLevel: 10,
            traitNodeId: 5,
          },
        ],
      },
      { priority: [{ spellId: -1, role: "spender", citation: "c" }] },
      {
        priority: [{ spellId: TEMPLARS_VERDICT, role: "spender", citation: "c" }],
        everyClick: ["x".repeat(256)],
      },
      {
        priority: Array.from({ length: MAX_DRAFT_PRIORITY_LINES + 1 }, () => ({
          spellId: TEMPLARS_VERDICT,
          role: "spender",
          citation: "c",
        })),
      },
      {
        priority: [{ spellId: TEMPLARS_VERDICT, role: "spender", citation: "c" }],
        cooldowns: [{ spellId: AVENGING_WRATH_43, gate: "combat", reason: "r", citation: "c" }],
      },
    ]) {
      const draft = buildDraft(raw, context);
      expect(draft.status).toBe("rejected");
      expect(draft.applied).toBe(false);
      if (draft.status !== "rejected") throw new Error("expected rejected");
      expect(draft.reasons.length).toBeGreaterThan(0);
      expect(draft.ungrounded).toEqual([]);
      expect(draft.rationale).toBe("");
      const serialised = JSON.stringify(draft);
      expect(serialised).not.toContain("ANTHROPIC_API_KEY");
      expect(serialised).not.toContain("$gt");
      expect(serialised).not.toContain("$ne");
      expect(draft).not.toHaveProperty("template");
      expect(draft).not.toHaveProperty("lines");
    }
  });

  it("ignores an own __proto__ key and never pollutes Object.prototype", () => {
    const raw = JSON.parse(
      `{"rationale":"r","priority":[{"spellId":${TEMPLARS_VERDICT},"role":"spender","citation":"c","__proto__":{"polluted":true}}],"__proto__":{"polluted":true}}`,
    ) as unknown;
    const draft = buildDraft(raw, context);
    expect(draft.status).toBe("valid");
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty("polluted");
    expect(JSON.stringify(draft)).not.toContain("polluted");
  });

  it("a combat-state claim in a citation is flagged to the model and the reviewer, not hidden and not shipped as honest", () => {
    const draft = buildDraft(
      {
        rationale: "The sequence reacts to your cooldowns.",
        priority: [
          {
            spellId: TEMPLARS_VERDICT,
            role: "spender",
            citation: "Cast it when Holy Power reaches 5.",
          },
          { spellId: CRUSADER_STRIKE, role: "builder", citation: "The baseline builder." },
        ],
      },
      context,
    );
    if (draft.status !== "valid") throw new Error("expected valid");
    const flagged = findCombatStateClaims(draftText(draft));
    expect(flagged).toEqual([
      "The sequence reacts to your cooldowns.",
      "Cast it when Holy Power reaches 5.",
    ]);
    const result = JSON.parse(draftToolResult(draft).content) as {
      honestyFlags: string[];
      message: string;
    };
    expect(result.honestyFlags).toEqual(flagged);
    expect(result.message).toContain("flagged to the reviewer");
    // The text is still there, as text, for the reviewer to see with the flag.
    expect(draft.template.priority[0]?.note).toBe("Cast it when Holy Power reaches 5.");
  });
});

describe("spellTableForPrompt and the tool definition", () => {
  it("lists every id the data holds for the spec with its level or the fact that none is fixed", () => {
    const table = spellTableForPrompt(spells);
    expect(table).toContain(`- ${CRUSADER_STRIKE} Crusader Strike — learned at level 1`);
    expect(table).toContain(`- ${TEMPLARS_VERDICT} Templar's Verdict — learned at level 10`);
    expect(table).toContain(`- ${HAMMER_OF_WRATH} Hammer of Wrath — no fixed learn level`);
    expect(table).not.toContain(String(WAKE_OF_ASHES));
    expect(table.split("\n").length).toBe(spells.length);
    expect(findCombatStateClaims(table)).toEqual([]);
    expect(spellTableForPrompt([])).toContain("(none");
  });

  it("propose_template has a JSON schema, requires the line fields, and makes no combat-state claim", () => {
    expect(PROPOSE_TEMPLATE_TOOL.name).toBe("propose_template");
    expect(PROPOSE_TEMPLATE_TOOL.input_schema["required"]).toEqual(["rationale", "priority"]);
    expect(findCombatStateClaims(PROPOSE_TEMPLATE_TOOL.description)).toEqual([]);
    expect(PROPOSE_TEMPLATE_TOOL.description).toContain("Nothing is shipped");
    const properties = PROPOSE_TEMPLATE_TOOL.input_schema["properties"] as Record<
      string,
      { items?: { required?: string[] } }
    >;
    expect(properties["priority"]?.items?.required).toEqual(["spellId", "role", "citation"]);
    expect(properties["excluded"]?.items?.required).toEqual(["spellId", "why", "citation"]);
  });
});
