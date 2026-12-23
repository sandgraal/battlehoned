import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CopyFromView } from "@/components/keybinds/slots/CopyFrom";
import { diffBinds, diffMacros } from "@/lib/copybinds";
import { loadRows } from "@/lib/reportstore";

import otherBinds from "../../fixtures/copybinds/other-binds.json";
import otherMacros from "../../fixtures/copybinds/other-macros.json";
import myBinds from "../../fixtures/reports/char-binds.json";
import myMacros from "../../fixtures/reports/char-macros.json";

const mine = myBinds.body;
const theirs = otherBinds.body;
const KINDS = ["char binds", "char macros"] as const;

describe("diffBinds on the fixture pair", () => {
  const diff = diffBinds(mine, theirs);

  it("changes exactly the keys that differ and can be bound", () => {
    expect(diff.changed.map((d) => d.change)).toEqual([
      { op: "bind", key: "Q", command: "MULTIACTIONBAR1BUTTON3" },
      { op: "bind", key: "E", command: "MULTIACTIONBAR1BUTTON1" },
      { op: "bind", key: "I", command: "ITEMTREE_OPEN" },
      { op: "unbind", key: "T" },
    ]);
  });

  it("says why the others are left, and counts the rest", () => {
    expect(diff.skipped.map((s) => [s.key, s.reason])).toEqual([
      ["F", "not-recorded"],
      ["G", "theirs-direct"],
    ]);
    expect(diff.same).toBe(2);
    expect(diff.onlyHere).toBeGreaterThan(100);
  });

  it("says what the key will do on this character's bars, not theirs", () => {
    const q = diff.changed[0];
    expect(q?.willDo).toContain("Fear");
    expect(q?.hereDoes).toContain("Will of the Forsaken");
    expect(q?.theirsDoes).toContain("Sacrifice");
  });

  it("never changes a key bound straight to a spell here", () => {
    const here = { keys: [{ key: "Q", command: "SPELL Fear", sources: ["record"] }, ...mine.keys.filter((k) => k.key !== "Q")] };
    expect(diffBinds(here, theirs).skipped).toContainEqual(expect.objectContaining({ key: "Q", reason: "here-direct" }));
  });

  it("binds nothing when this character has no record", () => {
    const here = { keys: mine.keys.map((k) => ({ ...k, sources: ["character file"] })) };
    expect(diffBinds(here, theirs).changed.map((d) => d.change.op)).toEqual(["unbind"]);
  });

  it("finds nothing between a report and itself", () => {
    expect(diffBinds(mine, mine).changed).toEqual([]);
  });

  it("yields only key changes, never a macro", () => {
    expect(diff.changed.every((d) => d.change.op === "bind" || d.change.op === "unbind")).toBe(true);
  });

  for (const left of ["keys_left_out", "commands_left_out"] as const) {
    it(`does not take a key for free when this record has ${left}`, () => {
      const without = { ...mine, keys: mine.keys.filter((k) => k.key !== "I"), [left]: 2 };
      const d = diffBinds(without, theirs);
      expect(d.changed.map((c) => c.key)).not.toContain("I");
      expect(d.skipped).toContainEqual(expect.objectContaining({ key: "I", reason: "here-unknown" }));
      // Keys the report does name are still copied.
      expect(d.changed.map((c) => c.key)).toContain("Q");
    });

    it(`says so when their record has ${left}, and unbinds nothing they do not name`, () => {
      const d = diffBinds(mine, { ...theirs, [left]: 2 });
      expect(d.theirsLeftOut).toBe(true);
      expect(d.changed).toEqual(diff.changed);
    });
  }
});

describe("diffMacros", () => {
  const list = diffMacros(myMacros.body, otherMacros.body) ?? [];

  it("offers only their character macros this one lacks", () => {
    expect(list.map((m) => [m.name, m.change !== null])).toEqual([
      ["Fear focus", true],
      ["Cut off", false],
    ]);
  });

  it("carries with each change the whole text it shows", () => {
    for (const m of list) if (m.change?.op === "macro add") expect(m.bodyShown).toBe(m.change.body);
  });

  it("shows control characters as codes and does not add them", () => {
    const hostile = { macros: [{ scope: "character", name: "x", body_lines: ["/say a\u202eb"], complete: true }] };
    const [m] = diffMacros(myMacros.body, hostile) ?? [];
    expect(m?.bodyShown).toBe("/say a⟨U+202E⟩b");
    expect(m?.change).toBeNull();
  });

  it("is null when a list is not synced", () => {
    expect(diffMacros(null, otherMacros.body)).toBeNull();
    expect(diffMacros(myMacros.body, null)).toBeNull();
  });
});

describe("CopyFromView", () => {
  const me = loadRows([myBinds, myMacros], KINDS);
  const other = { id: "o", label: "Other", reports: loadRows([otherBinds, otherMacros], KINDS) };
  const html = renderToStaticMarkup(<CopyFromView mine={me} sources={[other]} />);

  it("shows every macro body before the thing that adds it", () => {
    const macros = html.split('data-testid="copy-macro"').slice(1);
    expect(macros).toHaveLength(2);
    expect(macros[0]).toContain("/cast [@focus,harm,nodead][] Fear");
    expect(macros[0]?.indexOf("@focus")).toBeLessThan(macros[0]?.indexOf('data-testid="copy-macro-add"') ?? -1);
    expect(macros[1]).toContain("/cast Shadow Bolt");
    expect(macros[1]).not.toContain('data-testid="copy-macro-add"');
  });

  it("makes no file of its own: the workbench does", () => {
    expect(html).toContain('data-testid="copy-keys-add"');
    expect(html).not.toContain("data:application/toml");
  });

  it("names the command to run when this character's keys are not synced", () => {
    const empty = renderToStaticMarkup(<CopyFromView mine={loadRows([], KINDS)} sources={[]} />);
    expect(empty).toContain("battlehoned char binds");
  });
});
