import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import NAMES from "@/lib/bindingNames.json";
import { bindingNotes, cheatSheet, coachView, commandWords, keyRows, rawName } from "@/lib/keybinds";
import type { BindsCoachReport, BindsReport } from "@/lib/reports";

const LIST = "../lab/core/src/battlehoned/client_lists/binding-command.txt";
const BAR = /^(ACTIONBUTTON|MULTIACTIONBAR[1-7]BUTTON)([1-9]|1[0-2])$/;

describe("binding names", () => {
  it("are the game's own, as the package's list has them", () => {
    const want: Record<string, string> = {};
    for (const line of readFileSync(LIST, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#")) continue;
      const [name = "", , , label = ""] = line.split("\t");
      if (label && !BAR.test(name)) want[name] = label;
    }
    expect(NAMES).toEqual(want);
  });

  it("names a game command, a bar button and an addon's binding", () => {
    expect(commandWords("MOVEFORWARD")).toBe("Move Forward");
    expect(commandWords("MULTIACTIONBAR1BUTTON3")).toBe("Action Bar 2 (bottom left) button 3");
    expect(commandWords("QUESTIE_TOGGLE_JOURNEY")).toBe("Questie: toggle journey");
    expect(commandWords("CUSTOMTHING")).toBe("Customthing");
  });

  it("leaves what is no binding command as it is", () => {
    // Constructed: hostile and odd names.
    expect(commandWords("SPELL Fear")).toBe("SPELL Fear");
    expect(commandWords("constructor")).toBe("constructor");
    expect(commandWords("NONE")).toBe("NONE");
    expect(commandWords("A\u202eB")).toBe("A⟨U+202E⟩B");
    expect(rawName("SPELL Fear")).toBeUndefined();
    expect(rawName(null)).toBeUndefined();
    expect(rawName("QUESTIE_TOGGLE_JOURNEY")).toBe("QUESTIE_TOGGLE_JOURNEY");
  });

  it("keeps the raw name beside the words on a key and on the sheet", () => {
    const binds = { bindings: [{ key: ";", action: "QUESTIE_TOGGLE_JOURNEY", line: 1 }] } as unknown as BindsReport;
    const rows = keyRows(binds, null);
    expect(rows.get(";")?.what).toBe("Questie: toggle journey");
    expect(cheatSheet(rows)[0]?.rows).toEqual([{ cap: ";", what: "Questie: toggle journey", raw: "QUESTIE_TOGGLE_JOURNEY" }]);
  });
});

describe("the combat log's warning", () => {
  const warning = (log: Record<string, unknown>) =>
    coachView({ log: { warning: "the report's own words", ...log } } as unknown as BindsCoachReport).warning;

  it("names the other character by first name only", () => {
    expect(warning({ caster_match: "does not match", character_name: "Sandgraal", casters: ["Other-Realm-"] })).toBe(
      "The combat log used here has no casts by Sandgraal, so what it says you cast may be about Other.",
    );
  });

  it("never prints a name longer than a real one", () => {
    const said = warning({ caster_match: "does not match", character_name: "Sandgraal", casters: ["Abcdefghijklmnop-Realm-"] });
    expect(said).toContain("may be about another character.");
    expect(said).not.toContain("Abcdefgh");
  });

  it("says a shared first name, and is silent with no warning", () => {
    expect(warning({ caster_match: "first name shared", character_name: "Sandgraal" })).toContain("also called Sandgraal");
    expect(warning({})).toContain("may be another character's");
    expect(coachView({ log: {} } as unknown as BindsCoachReport).warning).toBeNull();
  });
});

describe("the combat log's warning, the rest of it", () => {
  const view = (log: Record<string, unknown>) => coachView({ log } as unknown as BindsCoachReport);
  // Constructed: the CLI's sentences, with a name stored as letter plus mark.
  const decomposed = "Ae\u0301lin";

  it("reads a decomposed name as the name, in both sentences", () => {
    const other = view({
      warning: "x",
      caster_match: "does not match",
      character_name: decomposed,
      casters: [`${decomposed}-Realm-`],
    });
    expect(other.warning).toBe(
      "The combat log used here has no casts by A\u00e9lin, so what it says you cast may be about A\u00e9lin.",
    );
    const shared = view({ warning: "x", caster_match: "first name shared", character_name: decomposed });
    expect(shared.warning).toContain("is also called A\u00e9lin,");
  });

  it("reads right with no usable name", () => {
    expect(view({ warning: "x", caster_match: "first name shared" }).warning).toBe(
      "Another of your characters has the same first name as this one, so what the combat log says you cast may be theirs.",
    );
  });

  it("keeps which characters share the first name", () => {
    const warning =
      "1/Sandgraal-Other, Rizzen/Sandgraal also have the first name Sandgraal, and the coach matches a log to a character by first name only: these casts may be another of your characters'.";
    expect(view({ warning, caster_match: "first name shared", character_name: "Sandgraal" }).warningDetail).toBe(
      "Also with that first name: Sandgraal-Other (realm folder 1), Sandgraal on Rizzen.",
    );
  });

  it("keeps how many logs were looked through", () => {
    const log = { caster_match: "does not match", character_name: "Sandgraal", casters: ["Other-Realm-"] };
    const tail = "; its casts are by Other-Realm-: the findings below may be about another character.";
    const several = `none of the 3 combat logs read has casts by Sandgraal, the character judged, so the newest is read${tail}`;
    expect(view({ ...log, warning: several }).warningDetail).toBe(
      "None of the 3 combat logs read has casts by Sandgraal, so the newest one is used.",
    );
    const one = `the newest combat log, the only one read, has no casts by Sandgraal, the character judged${tail}`;
    expect(view({ ...log, warning: one }).warningDetail).toContain("Only the newest combat log was read");
    const only = `the only combat log has no casts by Sandgraal, the character judged${tail}`;
    expect(view({ ...log, warning: only }).warningDetail).toBeNull();
  });
});

describe("the bindings report's notes", () => {
  it("puts the server caveat away, in plain words", () => {
    const server = "(the server can replace this file at login when binding sync is on; see battlehoned doctor)";
    expect(bindingNotes([server])).toEqual({
      beside: [],
      how: ["If key binding sync is on in the game, the server can replace your keys when you log in."],
    });
  });

  it("keeps what changes how the keys read beside them", () => {
    const none =
      "(a character has its own bindings-cache.wtf only when character-specific key bindings are on [verify]; without one it uses the account bindings)";
    expect(bindingNotes([none]).beside).toEqual(["This character has no keys of its own here, so it uses your account's."]);
    expect(bindingNotes(["(something new)", 3]).beside).toEqual(["Something new"]);
    expect(bindingNotes(["(new [verify], and again [verify])"]).beside).toEqual(["New (not yet confirmed), and again"]);
    expect(bindingNotes(undefined)).toEqual({ beside: [], how: [] });
  });
});
