import { describe, expect, it } from "vitest";

import { assistantText, fixFirst, keyLabels, killedBy, learnedSpells, macroAdvice, macroIdeas, oldRanks, unboundSpells } from "@/lib/advice";
import { coachView, keyRows, macroViews, type MacroView } from "@/lib/keybinds";
import type { BindsCoachReport, BindsReport, CharSpellsReport, MacrosCheckReport, MacrosReport } from "@/lib/reports";

import coach from "../../fixtures/keybinds/constructed/binds-coach.json";
import check from "../../fixtures/keybinds/constructed/macros-check.json";
import list from "../../fixtures/keybinds/constructed/macros-list.json";

// Constructed spellbook rows: the shape of `char spells`, nothing else.
const spell = (slot: number, name: string, over: Record<string, unknown> = {}) => ({
  slot, name, type: "Spell", subtext: null, passive: false, off_spec: false, keys: [], macro_keys: [], action_slots: [], ...over,
});
const book = {
  no_key: [3, 4],
  spells: [
    spell(1, "Bolt", { subtext: "Rank 1", keys: [{ key: "2", through_macro: false }] }),
    spell(2, "Bolt", { subtext: "Rank 2" }),
    spell(3, "Ward"),
    spell(4, "Searing Pain", { action_slots: [9] }),
    spell(5, "Later", { type: "FutureSpell", subtext: "Rank 9" }),
  ],
} as unknown as CharSpellsReport;
const coachBody = coach.body as unknown as BindsCoachReport;

const macro = (body: string, over: Partial<MacroView> = {}): MacroView => ({
  scope: "character", id: "01", idShown: "01", name: "M", nameShown: "M", body, bodyShown: body, characters: body.length,
  bytes: body.length, complete: true, findings: [], onNoBar: false, safe: true, addressable: true, ...over,
});

describe("spell advice", () => {
  it("finds a lower rank on a key and ignores spells not learned", () => {
    expect(oldRanks(learnedSpells(book))).toEqual([{ name: "Bolt", rank: 1, highest: 2, where: "on 2" }]);
  });

  it("orders spells with no key by casts, then bars", () => {
    expect(unboundSpells(book, coachBody).map((s) => [s.name, s.casts])).toEqual([["Searing Pain", 12], ["Ward", 0]]);
  });

  it("labels keys from the record, default keys included", () => {
    const rows = keyRows({ bindings: [] } as unknown as BindsReport, null, keyLabels(book));
    expect(rows.get("2")?.what).toBe("Bolt");
  });

  it("counts what killed you", () => {
    const m = { killed_by: [{ ability: "Ambush" }, { ability: "Ambush" }, { ability: "" }] };
    expect(killedBy([m])).toEqual({ total: 3, top: [{ ability: "Ambush", count: 2 }, { ability: "an attack the log did not name", count: 1 }] });
  });
});

describe("macro advice", () => {
  const spells = learnedSpells(book);

  it("suggests the highest rank and moving #showtooltip", () => {
    const got = macroAdvice(
      macro("/cast Bolt(Rank 1)\n#showtooltip", { findings: [{ rule: "showtooltip-not-first", detail: "d", line: 2 }] }),
      spells,
      true,
    );
    expect(got.level).toBe("better");
    expect(got.suggestion?.body).toBe("#showtooltip\n/cast Bolt(Rank 2)");
  });

  it("leaves chat text, the highest rank and an unsafe macro alone", () => {
    expect(macroAdvice(macro("/say Bolt(Rank 1)\n/cast Bolt(Rank 2)"), spells, true).level).toBe("fine");
    expect(macroAdvice(macro("/cast Bolt(Rank 1)", { safe: false }), spells, true).suggestion).toBeNull();
    expect(assistantText(macro("x", { safe: false }), macroAdvice(macro("x"), spells, true), spells, null)).toBeNull();
  });

  it("never reads a spell's name inside a longer one", () => {
    const known = learnedSpells({
      spells: [
        spell(1, "Heal", { subtext: "Rank 4" }),
        spell(2, "Healing Wave", { subtext: "Rank 5" }),
        spell(3, "Greater Heal", { subtext: "Rank 1" }),
        spell(4, "Flash Heal", { subtext: "Rank 1" }),
        spell(5, "Lesser Healing Wave", { subtext: "Rank 1" }),
      ],
    } as unknown as CharSpellsReport);
    for (const name of ["Greater Heal", "Flash Heal", "Lesser Healing Wave"]) {
      expect(macroAdvice(macro(`/cast [@target] ${name}(Rank 1)`), known, true).suggestion).toBeNull();
    }
    const got = macroAdvice(macro("/castsequence reset=3 Heal(Rank 1), !Heal(Rank 2)\n/cast [help]Heal(Rank 1); Healing Wave(Rank 1)"), known, true);
    expect(got.suggestion?.body).toBe("/castsequence reset=3 Heal(Rank 4), !Heal(Rank 4)\n/cast [help]Heal(Rank 4); Healing Wave(Rank 5)");
  });

  it("says broken before better, and copies the context for an assistant", () => {
    const m = macro("/cast Nothing", {
      findings: [
        { rule: "spell-not-in-spellbook", detail: "d", line: 1 },
        { rule: "not-on-action-bar", detail: "d", line: 1 },
      ],
    });
    const got = macroAdvice(m, spells, true);
    expect(got.level).toBe("broken");
    const text = assistantText(m, got, spells, "level 30 Warlock");
    expect(text).toContain("/cast Nothing");
    expect(text).toContain("Bolt (rank 2)");
    expect(text).not.toContain("Later");
  });

  it("offers a mouseover macro only when the player's macros share the condition", () => {
    const body = (n: string) => `/cast [@mouseover,harm][] ${n}`;
    expect(macroIdeas([macro(body("A"))], spells, coachBody)).toBeNull();
    const three = [macro(body("A")), macro(body("B")), macro(body("C"))];
    expect(macroIdeas(three, spells, coachBody)?.ideas).toEqual([
      { name: "Searing Pain", nameShown: "Searing Pain", casts: 12, body: "#showtooltip Searing Pain\n/cast [@mouseover,harm][] Searing Pain" },
    ]);
  });

  it("puts clicked spells and hard keys before broken macros", () => {
    const macros = macroViews(list.body as unknown as MacrosReport, check.body as unknown as MacrosCheckReport);
    const judged = macros.map((m) => ({ macro: m, advice: macroAdvice(m, [], true) }));
    const titles = fixFirst(coachView(coachBody), judged, []).map((a) => a.title);
    expect(titles[0]).toBe("Drain Life has no key");
    expect(titles[1]).toBe("Searing Pain is hard to reach (ALT-6)");
    expect(titles.some((t) => t.includes("Portal") || t.endsWith("macros may not work"))).toBe(true);
    expect(titles.join()).not.toContain("Life Tap");
  });
});
