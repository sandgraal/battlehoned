import { generateBundle, getTemplate } from "@gse/rotations";
import { CURRENT_GAME_VERSION, createSpellResolver } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import { findCombatStateClaims, HONESTY_DISCLOSURE } from "./honesty";
import { loadFixture } from "./test-support";

describe("findCombatStateClaims", () => {
  it("flags sentences that claim the sequence reacts to combat state", () => {
    const claims = [
      "It casts Wake of Ashes when the buff is up.",
      "Avenging Wrath is held until your Holy Power reaches 5.",
      "The macro reacts to your cooldowns.",
      "This checks the enemy count and swaps to AoE.",
      "It uses Divine Storm at 3 enemies.",
      "Once the cooldown is ready it fires Divine Toll.",
      "The sequence tracks your resources and spends them efficiently.",
    ];
    for (const claim of claims) expect(findCombatStateClaims(claim)).toEqual([claim]);
  });

  it("catches the phrasings the 2026-09-15 domain review reproduced as misses", () => {
    const claims = [
      // Adjective between the verb and the noun.
      "It reacts to low health.",
      "It reacts to missing buffs.",
      "The macro tracks active procs and spends them.",
      // Predicate alone under a conditional; the noun is inside "off cooldown".
      "It fires Divine Toll when Avenging Wrath is off cooldown.",
      "It uses it when it is off cooldown.",
      "Once Blade of Justice comes off cooldown it presses it.",
      "If Art of War procs it casts Blade of Justice.",
      "As soon as Wake of Ashes is ready the button presses it.",
      // Count before the noun.
      "It swaps to AoE when there are 3 enemies.",
      "If there is more than one target it uses Divine Storm.",
      // Waiting and pooling.
      "It waits for the proc before casting.",
      "It pools resources and dumps them during burst.",
      "It holds Avenging Wrath until your Holy Power is full.",
    ];
    for (const claim of claims) expect(findCombatStateClaims(claim)).toEqual([claim]);
  });

  it("lets honest, negated statements through", () => {
    const honest = [
      "GSE cannot read Holy Power, buffs or cooldowns, so the order is statistical weighting.",
      "It does not react to your cooldowns; hold Alt when you decide.",
      "The button tries Templar's Verdict first on each click; if it cannot be cast the click falls through to Judgment.",
      "Every condition on resources and enemy count is dropped because GSE cannot read them.",
      "The Alt-gated lines press only while you hold Alt in combat.",
      "The two Alt-gated lines only press while you hold Alt in combat, so the cooldowns are spent when you decide, not at the end of a pull.",
      "Gated cooldowns sit at the lowest priority: hold Alt for up to 66 clicks (about 16.5 seconds at 250 ms per click) before the loop reaches them.",
      "Hold Alt across the pull rather than tapping it.",
      "Review the diff and accept it if that is the order you want.",
      "If the tool reports validation errors, fix them and call it again.",
      HONESTY_DISCLOSURE,
    ];
    for (const sentence of honest) expect(findCombatStateClaims(sentence)).toEqual([]);
  });

  it("raises no false positive on the real wizard guide copy or the honest fixtures' prose", () => {
    const resolver = createSpellResolver(CURRENT_GAME_VERSION);
    for (const specId of [63, 70, 72]) {
      const bundle = generateBundle({
        template: getTemplate(specId)!,
        level: 90,
        habits: { cooldowns: true, aoe: true, pet: true, autoTarget: true },
        resolver,
      })!;
      expect(findCombatStateClaims(bundle.guide.join("\n")), `spec ${specId}`).toEqual([]);
    }
    for (const name of ["explain-ret-90", "refine-ret-90"]) {
      const fixture = loadFixture(name);
      for (const turn of fixture.turns as {
        content: { type: string; text?: string; input?: { rationale?: string } }[];
      }[]) {
        for (const block of turn.content) {
          const text = block.type === "text" ? block.text : block.input?.rationale;
          if (text !== undefined) expect(findCombatStateClaims(text), name).toEqual([]);
        }
      }
    }
  });

  it("returns flagged sentences in order and only once each", () => {
    const text =
      "First, an honest line: GSE cannot see buffs. Then it fires Judgment when the buff is up. And it watches your health.";
    expect(findCombatStateClaims(text)).toEqual([
      "Then it fires Judgment when the buff is up.",
      "And it watches your health.",
    ]);
  });
});
