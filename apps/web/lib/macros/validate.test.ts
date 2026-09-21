import { describe, expect, it } from "vitest";

import { MACRO_LIMIT_RULE_ID, validatePlainMacro, validatePlainMacroBody } from "./validate";
import { MACRO_CHARACTER_LIMIT } from "./types";

const GAME_VERSION = "12.1.0";

describe("validatePlainMacroBody — syntax (reuses @gse/core macro-line validation)", () => {
  it("passes a well-formed macro with conditionals, modifiers and targeting", () => {
    const body =
      "#showtooltip\n/cast [mod:shift,@focus][@mouseover,harm][] Fireball\n/target [@mouseover]";
    const result = validatePlainMacroBody(body, GAME_VERSION);
    expect(result.findings).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("flags an unknown slash command", () => {
    const result = validatePlainMacroBody("/foobar something", GAME_VERSION);
    expect(result.findings.map((f) => f.ruleId)).toContain("E_UNKNOWN_COMMAND");
    expect(result.valid).toBe(false);
  });

  it("flags an unknown conditional and states macros cannot read combat state", () => {
    const result = validatePlainMacroBody("/cast [cooldown:ready] Fireball", GAME_VERSION);
    const finding = result.findings.find((f) => f.ruleId === "E_UNKNOWN_CONDITIONAL");
    expect(finding).toBeDefined();
    // The reused @gse/core message is itself an honesty statement.
    expect(finding?.message.toLowerCase()).toContain("cooldowns");
  });

  it("flags the removed [talent:x/y] conditional", () => {
    const result = validatePlainMacroBody("/cast [talent:1/1] Fireball", GAME_VERSION);
    expect(result.findings.map((f) => f.ruleId)).toContain("E_TALENT_COND");
  });

  it("flags a malformed bracket group", () => {
    const result = validatePlainMacroBody("/cast [harm Fireball", GAME_VERSION);
    expect(result.findings.map((f) => f.ruleId)).toContain("E_UNKNOWN_CONDITIONAL");
  });

  it("does not surface sequence-body warnings (chat lines, spell names) as errors", () => {
    // A plain macro legitimately uses spell names and chat lines; neither is an error here.
    const result = validatePlainMacroBody("/cast Flash Heal\n/say Healing you!", GAME_VERSION);
    expect(result.findings).toEqual([]);
    expect(result.valid).toBe(true);
  });
});

describe("validatePlainMacroBody — 255-character limit", () => {
  it("accepts a macro at exactly the limit", () => {
    const body = "/cast " + "A".repeat(MACRO_CHARACTER_LIMIT - "/cast ".length);
    const result = validatePlainMacroBody(body, GAME_VERSION);
    expect(result.characterCount).toBe(MACRO_CHARACTER_LIMIT);
    expect(result.overLimit).toBe(false);
    expect(result.findings.map((f) => f.ruleId)).not.toContain(MACRO_LIMIT_RULE_ID);
  });

  it("flags a macro one character over the limit", () => {
    const body = "/cast " + "A".repeat(MACRO_CHARACTER_LIMIT + 1 - "/cast ".length);
    const result = validatePlainMacroBody(body, GAME_VERSION);
    expect(result.characterCount).toBe(MACRO_CHARACTER_LIMIT + 1);
    expect(result.overLimit).toBe(true);
    const finding = result.findings.find((f) => f.ruleId === MACRO_LIMIT_RULE_ID);
    expect(finding?.severity).toBe("error");
    expect(result.valid).toBe(false);
  });
});

describe("validatePlainMacro record helper", () => {
  it("validates a macro record's body", () => {
    const result = validatePlainMacro(
      {
        id: "m1",
        name: "Test",
        scope: "character",
        body: "/foobar x",
        createdAt: "2026-09-20T00:00:00.000Z",
        updatedAt: "2026-09-20T00:00:00.000Z",
      },
      GAME_VERSION,
    );
    expect(result.valid).toBe(false);
  });
});
