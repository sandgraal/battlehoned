// The keys page on real keys (M31-13). Every report here is constructed,
// shaped like the CLI's; no player's data is in it.
import { describe, expect, it } from "vitest";

import type { CharBindsReport } from "../../src/generated/reports";
import { fixFirst, keyLabels, learnedSpells, macroAdvice, OFTEN, unboundSpells } from "../../src/lib/advice";
import {
  coachView,
  commandChoices,
  commandWords,
  currentSpells,
  keyRows,
  keysSentSince,
  keyMark,
  keyStory,
  KIND_WORDS,
  offWords,
  spokenKey,
  macroCheckView,
  macroViews,
  spellKeys,
} from "../../src/lib/keybinds";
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
    { spell_name: "Drain Life", casts: 7, slots: [9], detail: "on action slot(s) no key reaches", fix: null, no_fix: "no key" },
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

  it("shows the saved file's value over the addon's older record, and marks the difference", () => {
    const moved = { bindings: [{ key: "3", action: "NONE" }] } as unknown as BindsReport;
    const row = keyRows(moved, null, keyLabels(currentSpells(spells, moved, record)), record).get("3");
    expect(row).toMatchObject({ command: "NONE", what: "off", gameHeld: ["ACTIONBUTTON3"], sentSince: false });
  });

  it("gives the spell lists the same answer as the keyboard", () => {
    const moved = { bindings: [{ key: "3", action: "NONE" }] } as unknown as BindsReport;
    const now = currentSpells(spells, moved, record);
    expect(spellKeys(now).has("will of the forsaken")).toBe(false);
    expect(unboundSpells(now, null).map((s) => s.name)).toContain("Will of the Forsaken");
    expect(answers(learnedSpells(now), null).map((a) => `${a.name}: ${answerWords(a)}`)).toContain("Will of the Forsaken: no key");
  });

  it("says a change the site sent was applied after the record", () => {
    const saved = { ...record, record_mtime_ns: Date.parse("2026-12-20T10:00:00Z") * 1e6 } as CharBindsReport;
    const plan = (decidedAt: string) => ({
      kind: "proposal",
      status: "applied",
      body: { character: "1/Sam-Example", changes: [{ op: "unbind", key: "3" }] },
      createdAt: decidedAt,
      decidedAt,
      expiresAt: null,
    });
    expect([...keysSentSince([plan("2026-12-21T10:00:00Z")], "1/Sam-Example", saved)]).toEqual(["3"]);
    expect(keysSentSince([plan("2026-12-19T10:00:00Z")], "1/Sam-Example", saved).size).toBe(0);
    expect(keysSentSince([plan("2026-12-21T10:00:00Z")], "1/Other-Example", saved).size).toBe(0);
  });
});

describe("a default is not nothing (finding 3)", () => {
  it("shows W as held by the game, not in the saved file", () => {
    const rows = keyRows(binds, null, undefined, record);
    expect(rows.get("W")).toMatchObject({ what: "Move Forward", inGameOnly: true, gameHeld: null });
    expect(rows.get("Q")?.inGameOnly).toBe(false);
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
      "Cast 7 times. It is on a button with no key",
    ]);
    expect(fixFirst(view, [], [])[0]?.why).toBe("Cast 7 times. It is on a button with no key.");
    expect(items[0]?.noFix).toBe("Put it on an action bar in the game first.");
  });

  it("keeps a spell cast once or twice out of Fix first, and in the full list (M31-20)", () => {
    const log = (rows: { spell_name: string; casts?: number }[]) =>
      coachView({ cast_without_bind: rows.map((r) => ({ slots: [], ...r })) } as unknown as BindsCoachReport);
    const titles = (rows: { spell_name: string; casts?: number }[]) => fixFirst(log(rows), [], []).map((a) => a.title);
    const old = [{ spell_name: "Demon Skin", casts: 1 }];
    expect(titles(old)).toEqual([]);
    expect(titles([{ spell_name: "Demon Skin", casts: OFTEN - 1 }])).toEqual([]);
    expect(log(old).findings).toBe(1);
    expect(titles([...old, { spell_name: "Drain Life", casts: OFTEN }])).toEqual(["Drain Life has no key"]);
    // Two ranks of one spell are one spell; a count not given is not a small one.
    expect(titles([{ spell_name: "Bolt", casts: 3 }, { spell_name: "Bolt", casts: 2 }])).toHaveLength(2);
    expect(titles([{ spell_name: "Bolt" }])).toEqual(["Bolt has no key"]);
    // A rank with no count stays unknown, not the sum of the other ranks.
    expect(log([{ spell_name: "Bolt", casts: 1 }, { spell_name: "Bolt" }]).sections.flatMap((s) => s.items.map((i) => i.casts))).toEqual([1, null]);
    expect(titles([{ spell_name: "Bolt", casts: 1 }, { spell_name: "Bolt" }])).toEqual(["Bolt has no key"]);
  });

  it("drops the key cost from a fix's words", () => {
    const moved = {
      cast_without_bind: [{ spell_name: "Drain Life", casts: 2, slots: [9], fix: { words: "bind T (cost 2) to Action Button 9", changes: [] } }],
    } as unknown as BindsCoachReport;
    const items = coachView(moved).sections.find((s) => s.id === "cast-without-bind")?.items ?? [];
    expect(items[0]?.fix?.words).toBe("bind T to Action Button 9");
  });
});

describe("the Bind to list", () => {
  const words = (c: string) => commandWords(c);
  const commands = ["ACTIONBUTTON10", "ACTIONBUTTON2", "BONUSACTIONBUTTON1", "MOVEFORWARD", "TARGETSELF", "OPENCHAT", "SOMEADDON_TOGGLE"];

  it("is grouped, with numbers in number order", () => {
    const groups = commandChoices(commands, words);
    expect(groups.map((g) => g.group)).toEqual(["Action bars", "Pet bar", "Movement", "Targeting", "Interface", "Addons and macros"]);
    expect(groups[0]?.items.map((i) => i.command)).toEqual(["ACTIONBUTTON2", "ACTIONBUTTON10"]);
  });

  it("keeps what is typed, and the chosen command", () => {
    const groups = commandChoices(commands, words, "forward", "OPENCHAT");
    expect(groups.flatMap((g) => g.items.map((i) => i.command))).toEqual(["MOVEFORWARD", "OPENCHAT"]);
  });
});

describe("a turned-off key", () => {
  it("is not the same as a key the saved file does not list", () => {
    const off = keyRows({ bindings: [{ key: "N", action: "NONE" }] } as unknown as BindsReport, null);
    expect(off.get("N")?.what).toBe("off");
    expect(KIND_WORDS.cleared).toBe("Turned off: this key does nothing in the game, so it is free to use");
    expect(KIND_WORDS.cleared).not.toBe(KIND_WORDS.free);
  });
});

describe("a turned-off key the game still held, and the marks", () => {
  const file = { bindings: [{ key: "3", action: "NONE" }, { key: "N", action: "NONE" }] } as unknown as BindsReport;
  const rows = keyRows(file, null, undefined, record);
  const held = rows.get("3");
  const free = rows.get("N");
  if (!held || !free) throw new Error("no rows");

  it("does not say it does nothing where the game held something", () => {
    expect(offWords(held)).toBe("Turned off in the saved file. The game had Action Bar button 3 here when you last played.");
    expect(keyStory(held)).toBeNull();
    expect(spokenKey(held, "off")).toBe("Turned off in the saved file. The game had Action Bar button 3 here when you last played, differs");
  });

  it("keeps the whole sentence where the record held nothing", () => {
    expect(offWords(free)).toBe(KIND_WORDS.cleared);
    expect(keyMark(free)).toBeNull();
  });

  it("marks only a difference or an update, not every key the game holds", () => {
    const w = keyRows(binds, null, undefined, record).get("W");
    if (!w) throw new Error("no W");
    expect(keyMark(w)).toBeNull();
    expect(spokenKey(w, "Move Forward")).toBe("Move Forward, in game, not in the saved file");
    expect(keyMark({ ...held, sentSince: true })?.word).toBe("updated");
    expect(keyMark(held)?.word).toBe("differs");
  });
});

describe("a key bound straight to another macro or spell than the spell report says", () => {
  const spell = (slot: number, name: string, keys: unknown[], macroKeys: unknown[]) => ({
    slot,
    name,
    type: "Spell",
    passive: false,
    keys,
    macro_keys: macroKeys,
    action_slots: [],
  });
  const stale = {
    no_key: [],
    spells: [
      spell(1, "Will of the Forsaken", [], [{ key: "F", macro: "Old", slot: null }]),
      spell(2, "Fear", [{ key: "G", slot: null, direct: true }], []),
    ],
  } as unknown as CharSpellsReport;
  const inForce = (f: string, g: string) =>
    ({
      scope: "character",
      bindings: [
        { key: "F", action: f },
        { key: "G", action: g },
      ],
    }) as unknown as BindsReport;
  const left = (binds: BindsReport) => [...spellKeys(currentSpells(stale, binds, null)).keys()];

  it("drops what only the old macro casts, and the other spell", () => {
    const now = currentSpells(stale, inForce("MACRO New", "SPELL Shadow Bolt"), null);
    expect([...spellKeys(now).keys()]).toEqual([]);
    expect(unboundSpells(now, null).map((s) => s.name)).toEqual(["Fear", "Will of the Forsaken"]);
  });

  it("keeps the same name, whatever its case, and a spell's rank", () => {
    expect(left(inForce("MACRO old", "SPELL Fear(Rank 2)"))).toEqual(["will of the forsaken", "fear"]);
  });

  it("goes by the character file in force, not the account file's older line", () => {
    // The spell report took F and G from the account file; this character's own file names only F, for another.
    const own = { scope: "character", bindings: [{ key: "F", action: "MACRO New" }] } as unknown as BindsReport;
    expect(left(own)).toEqual([]);
  });
});
