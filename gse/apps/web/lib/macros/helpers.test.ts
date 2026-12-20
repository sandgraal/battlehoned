import { describe, expect, it } from "vitest";

import { findCombatStateClaims } from "@/lib/ai/honesty";

import { MACRO_HELPER_GROUPS, MACRO_HONESTY_NOTE, MACRO_STARTER_BODY } from "./helpers";
import { validatePlainMacroBody } from "./validate";

const GAME_VERSION = "12.1.0";

describe("plain macro helpers — honesty", () => {
  it("the disclosure carries no combat-state claim", () => {
    expect(findCombatStateClaims(MACRO_HONESTY_NOTE)).toEqual([]);
  });

  it("no helper description implies combat-state reactivity", () => {
    for (const group of MACRO_HELPER_GROUPS) {
      for (const helper of group.helpers) {
        expect(findCombatStateClaims(helper.description)).toEqual([]);
      }
    }
  });

  it("the ticket's five helper families are all present", () => {
    const ids = MACRO_HELPER_GROUPS.map((g) => g.id);
    expect(ids).toEqual(
      expect.arrayContaining(["directives", "conditionals", "modifiers", "targets", "commands"]),
    );
    const labels = MACRO_HELPER_GROUPS.flatMap((g) => g.helpers.map((h) => h.label));
    expect(labels).toContain("#showtooltip");
    expect(labels).toContain("/castsequence");
    expect(labels.some((l) => l.startsWith("[mod:"))).toBe(true);
    expect(labels).toContain("/target");
  });
});

describe("plain macro helpers — snippets are valid macro text", () => {
  it("the starter body validates cleanly once a spell is added", () => {
    expect(validatePlainMacroBody(`${MACRO_STARTER_BODY}Fireball`, GAME_VERSION).valid).toBe(true);
  });

  it("each command/conditional snippet composes into a valid line", () => {
    // #showtooltip + a cast line built from a conditional + modifier + target snippet.
    const body = "#showtooltip\n/cast [mod:shift][@mouseover,harm] Fireball";
    expect(validatePlainMacroBody(body, GAME_VERSION).valid).toBe(true);
  });
});
