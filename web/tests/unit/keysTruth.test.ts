// The keys page on real keys (M31-13). Every report here is constructed,
// shaped like the CLI's; no player's data is in it.
import { describe, expect, it } from "vitest";

import type { CharBindsReport } from "../../src/generated/reports";
import { fixFirst, keyLabels, learnedSpells, macroAdvice, unboundSpells } from "../../src/lib/advice";
import { coachView, keyRows, KIND_WORDS, macroCheckView, macroViews, spellKeys } from "../../src/lib/keybinds";
import { answers, answerWords } from "../../src/lib/keyspells";
import { commandUnknown, effectiveCommand, proposalProblems, swapChanges } from "../../src/lib/proposal";
import type { BindsCoachReport, BindsReport, CharSpellsReport, MacrosCheckReport, MacrosReport } from "../../src/lib/reports";

/** `binds list`: only what differs from the game's defaults. */
const binds = { bindings: [{ key: "Q", action: "MULTIACTIONBAR1BUTTON1" }] } as unknown as BindsReport;

const recordKey = (key: string, command: string, agreement = "not in a file", client = true) => ({
  key,
  command,
  agreement,
  client_command: client,
  sources: agreement === "both" ? ["character file", "record"] : ["record"],
});
const record = {
  keys: [
    recordKey("3", "ACTIONBUTTON3"),
    recordKey("4", "ACTIONBUTTON4"),
    recordKey("W", "MOVEFORWARD"),
    recordKey("Q", "MULTIACTIONBAR1BUTTON1", "both"),
    recordKey("CTRL-F12", "ITEMTREE_OPEN", "not in a file", false),
  ],
} as unknown as CharBindsReport;

const spells = {
  no_key: [2],
  spells: [
    {
      slot: 1,
      name: "Will of the Forsaken",
      type: "Spell",
      passive: false,
      keys: [],
      macro_keys: [{ key: "3", macro: "OhShit", slot: 3 }],
      action_slots: [],
    },
    { slot: 2, name: "Drain Life", type: "Spell", passive: false, keys: [], macro_keys: [], action_slots: [] },
  ],
} as unknown as CharSpellsReport;

const coach = {
  cast_without_bind: [
    {
      spell_name: "Will of the Forsaken",
      casts: 1,
      slots: [],
      detail: "on no action slot: cast from a macro, the spellbook or an addon's button",
      no_fix: "it is on no action button",
    },
    { spell_name: "Drain Life", casts: 3, slots: [9], detail: "on action slot(s) no key reaches", fix: null, no_fix: "no key" },
  ],
} as unknown as BindsCoachReport;

describe("a spell a bound macro casts has a key (finding 1)", () => {
  const view = coachView(coach, spellKeys(spells));
  const advice = fixFirst(view, [], []);

  it("is not under Fix these first, and agrees with Interrupts and defensives", () => {
    expect(advice.map((a) => a.title)).toEqual(["Drain Life has no key"]);
    const list = answers(learnedSpells(spells), coach);
    expect(list.map((a) => `${a.name}: ${answerWords(a)}`)).toContain("Will of the Forsaken: on 3");
  });

  it("is not a spell with no key, whatever the report's list says", () => {
    const stale = { ...spells, no_key: [1, 2] };
    expect(unboundSpells(stale, coach).map((s) => s.name)).toEqual(["Drain Life"]);
  });

  it("is not hard to reach when a macro puts it on an easy key", () => {
    const hard = {
      costs: { table: { high_cost: 4, unlisted: 5, keys: { "3": 1 }, modifiers: {} } },
      frequent_on_high_cost: [{ spell_name: "Will of the Forsaken", casts: 9, share: 0.5, keys: [{ key: "F9" }] }],
    } as unknown as BindsCoachReport;
    expect(coachView(hard, spellKeys(spells)).findings).toBe(0);
    expect(coachView(hard).findings).toBe(1);
  });
});

describe("the main bar's default keys can be changed (finding 2)", () => {
  const rows = keyRows(binds, null, keyLabels(spells), record);

  it("knows the command of a key the saved file leaves out", () => {
    expect(rows.get("3")).toMatchObject({ command: "ACTIONBUTTON3", what: "macro OhShit" });
    expect(rows.get("4")?.command).toBe("ACTIONBUTTON4");
  });

  it("swaps and unbinds it with a proposal the app accepts", () => {
    const changes = swapChanges([], { key: "3", command: rows.get("3")?.command ?? null }, { key: "Q", command: rows.get("Q")?.command ?? null });
    expect(changes).toEqual([
      { op: "bind", key: "3", command: "MULTIACTIONBAR1BUTTON1" },
      { op: "bind", key: "Q", command: "ACTIONBUTTON3" },
    ]);
    expect(proposalProblems("Sam-Example", changes ?? [])).toEqual([]);
    expect(effectiveCommand(rows.get("3")?.command ?? null, [{ op: "unbind", key: "3" }], "3")).toBeNull();
  });

  it("still refuses a key whose command no report gives", () => {
    const row = keyRows(binds, null, keyLabels(spells)).get("3");
    expect(row?.command).toBeNull();
    expect(commandUnknown({ key: "3", command: null, known: false }, [])).toBe(true);
  });

  it("lets the saved file win over the addon's older record", () => {
    const moved = { bindings: [{ key: "3", action: "NONE" }] } as unknown as BindsReport;
    expect(keyRows(moved, null, undefined, record).get("3")?.command).toBe("NONE");
  });
});

describe("a default is not nothing (finding 3)", () => {
  it("shows W as the game's default", () => {
    const rows = keyRows(binds, null, undefined, record);
    expect(rows.get("W")).toMatchObject({ what: "Move Forward", isDefault: true });
    expect(rows.get("Q")?.isDefault).toBe(false);
    // An addon's command is not the game's default.
    expect(rows.get("CTRL-F12")?.isDefault).toBe(false);
  });

  it("says a key no report names is not in the saved file", () => {
    expect(keyRows(binds, null).has("W")).toBe(false);
    expect(KIND_WORDS.free).toBe("not in the saved file");
  });
});

describe("a pet's spell in a macro cannot be checked (finding 4)", () => {
  const list = {
    scope: "character",
    macros: [{ id: "01", name: "Devour!", body_lines: ["/cast Devour Magic"], complete: true }],
  } as unknown as MacrosReport;
  const check = {
    findings: [
      {
        rule: "spell-not-in-spellbook",
        macro: { scope: "character", id: "01" },
        name: "Devour!",
        detail: "'Devour Magic' is not in the spellbook record (it may be an item)",
      },
    ],
  } as unknown as MacrosCheckReport;
  const [macro] = macroViews(list, check);
  if (!macro) throw new Error("no macro");

  it("is not called broken for a class with a pet", () => {
    const advice = macroAdvice(macro, true, undefined, true);
    expect(advice.level).toBe("unsure");
    expect(advice.problems[0]?.words).toBe(
      "Cannot be checked: your spellbook does not list Devour Magic. It may be your pet's spell, or one you have not learned.",
    );
    expect(fixFirst(null, [{ macro, advice }], [])).toEqual([]);
    expect(macroCheckView(check, true).findings[0]?.items[0]?.rule).toBe("cannot be checked");
  });

  it("is still flagged for a class without one", () => {
    expect(macroAdvice(macro, true).level).toBe("broken");
  });
});

describe("the coach in plain words (finding 5)", () => {
  it("says once and 3 times, and no report sentence", () => {
    const view = coachView(coach);
    const items = view.sections.find((s) => s.id === "cast-without-bind")?.items ?? [];
    expect(items.map((i) => i.detail)).toEqual([
      "Cast once. It is on no action bar",
      "Cast 3 times. It is on a button with no key",
    ]);
    expect(fixFirst(view, [], [])[0]?.why).toBe("Cast once. It is on no action bar.");
    expect(items[0]?.noFix).toBe("Put it on an action bar in the game first.");
  });

  it("drops the key cost from a fix's words", () => {
    const moved = {
      cast_without_bind: [{ spell_name: "Drain Life", casts: 2, slots: [9], fix: { words: "bind T (cost 2) to Action Button 9", changes: [] } }],
    } as unknown as BindsCoachReport;
    const items = coachView(moved).sections.find((s) => s.id === "cast-without-bind")?.items ?? [];
    expect(items[0]?.fix?.words).toBe("bind T to Action Button 9");
  });
});
