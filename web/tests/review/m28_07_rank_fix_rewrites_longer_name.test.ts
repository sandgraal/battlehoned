// Probe from review of m28/07-coaching; reproduces the rank fix rewriting a
// spell whose name ends in another learned spell's name: "Greater Heal(Rank 1)"
// is read as "Heal(Rank 1)" and its one-press fix (queued, applied without a
// second confirmation under ADR-0054) becomes "Greater Heal(Rank 4)", a rank
// the player does not have. Constructed spellbook rows, labelled as such.
//   npx vitest run --config tests/review/vitest.config.ts
import { describe, expect, it } from "vitest";

import { learnedSpells, macroAdvice } from "@/lib/advice";
import type { MacroView } from "@/lib/keybinds";
import type { CharSpellsReport } from "@/lib/reports";

const spell = (slot: number, name: string, subtext: string) => ({
  slot, name, type: "Spell", subtext, passive: false, off_spec: false, keys: [], macro_keys: [], action_slots: [],
});
const macro = (body: string): MacroView => ({
  scope: "character", id: "01", idShown: "01", name: "M", nameShown: "M", body, bodyShown: body, characters: body.length,
  bytes: body.length, complete: true, findings: [], onNoBar: false, safe: true, addressable: true,
});

// Constructed: a priest who knows Heal 1-4 and Greater Heal 1 only.
const spells = learnedSpells({
  no_key: [],
  spells: [
    spell(1, "Heal", "Rank 1"), spell(2, "Heal", "Rank 2"), spell(3, "Heal", "Rank 3"), spell(4, "Heal", "Rank 4"),
    spell(5, "Greater Heal", "Rank 1"),
  ],
} as unknown as CharSpellsReport);

describe("rank fix on a name that ends in another spell's name", () => {
  it("leaves Greater Heal(Rank 1) alone when it is the highest Greater Heal known", () => {
    const got = macroAdvice(macro("#showtooltip\n/cast Greater Heal(Rank 1)"), spells, true);
    expect(got.suggestion).toBeNull();
    expect(got.level).toBe("fine");
  });

  it("positive control: Heal(Rank 1) on its own is still upgraded", () => {
    const got = macroAdvice(macro("#showtooltip\n/cast Heal(Rank 1)"), spells, true);
    expect(got.suggestion?.body).toBe("#showtooltip\n/cast Heal(Rank 4)");
  });
});
