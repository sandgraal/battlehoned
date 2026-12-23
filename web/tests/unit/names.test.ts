/**
 * The project was `wowlab` up to release 0.7.0 (M30-14). A player's computer
 * may still run that release, and reports made by it are stored, so the site
 * reads both names wherever it reads one, and writes only the new one.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { planForCommand } from "@/components/addons/actionPlans";
import { doctorView } from "@/components/sync/views";
import { accountEmail } from "@/lib/bnetauth";
import { afterCommand, kindCommand } from "@/lib/command";
import { needsAddon } from "@/lib/syncwords";

describe("the command's old and new word", () => {
  it.each(["battlehoned", "wowlab"])("reads a line that starts with %s", (word) => {
    expect(afterCommand([word, "sync", "setup", "wls1.x"])).toEqual(["sync", "setup", "wls1.x"]);
    expect(needsAddon(`${word} char gear`)).toBe(true);
    expect(needsAddon(`${word} addons list`)).toBe(false);
    expect(planForCommand(`${word} addons update --all`)).not.toBeNull();
  });

  it("reads no other word as the command", () => {
    expect(afterCommand(["rm", "addons", "update"])).toBeNull();
    expect(afterCommand([])).toBeNull();
    expect(planForCommand("other addons update --all")).toBeNull();
  });
});

describe("the gear upgrades kind", () => {
  it("is shown by its command, never by its stored name", () => {
    expect(kindCommand("char twink")).toBe("battlehoned char upgrades");
    expect(kindCommand("char gear")).toBe("battlehoned char gear");
    expect(needsAddon("battlehoned char upgrades")).toBe(true);
  });
});

describe("what a release before the rename sent", () => {
  it.each(["battlehoned", "wowlab"])("shows doctor's version from its %s field", (field) => {
    expect(doctorView({ [field]: { version: "0.7.0" } }).version).toBe("0.7.0");
  });
});

describe("what never changes with the name", () => {
  it("keeps each player's account: the label in the hash is pinned by its result", () => {
    // Worked out apart from the code: HMAC-SHA256 of "wowlab-bnet:123456789"
    // under this constructed pepper. Another label gives every player a new,
    // empty account at their next sign-in.
    expect(accountEmail("123456789", "constructed-pepper")).toBe(
      "bnet-7f3b1278e71cb100488b6d4989dff9b84360eddc6ea8990ba2cc0388d3e2a052@players.invalid",
    );
  });
});

describe("the words a player reads", () => {
  /** The strings and the text of a file, without its comments and names. */
  function spoken(file: string): { line: number; text: string }[] {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const out: { line: number; text: string }[] = [];
    const walk = (node: ts.Node): void => {
      if (
        ts.isJsxText(node) ||
        ts.isStringLiteralLike(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddleOrTemplateTail(node)
      ) {
        out.push({ line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: node.text });
      }
      ts.forEachChild(node, walk);
    };
    walk(source);
    return out;
  }

  // As a word of its own. In `twink-row`, `#twink` or `@/lib/twinkplan` it is a
  // name in the code; "char twink" is the kind as the database stores it, and
  // "twink" alone an id. `kindCommand` gives the words shown for that kind.
  const says = (text: string) =>
    !["char twink", "twink"].includes(text) && /(?:^|[\s("'])twink(?:s|ed|ing)?(?=$|[\s.,;:!?)"'])/i.test(text);

  function files(folder: string): string[] {
    return readdirSync(folder, { withFileTypes: true }).flatMap((e) => {
      const at = path.join(folder, e.name);
      if (e.isDirectory()) return e.name === "generated" ? [] : files(at);
      return /\.tsx?$/.test(e.name) ? [at] : [];
    });
  }

  it("finds the word where a page would show it (constructed)", () => {
    expect(["For twinks and others", "Plan twink gaps", "the twink report", "twinks"].filter(says)).toHaveLength(4);
    expect(["char twink", "twink", "twink-row v-", "#twink", "Plan on ForeverTwinking"].filter(says)).toEqual([]);
  });

  it("never say twink", () => {
    const src = path.join(process.cwd(), "src");
    const found = files(src).flatMap((file) =>
      spoken(file)
        .filter((s) => says(s.text))
        .map((s) => `${path.relative(src, file)}:${String(s.line)}: ${s.text.trim().slice(0, 100)}`),
    );
    expect(found).toEqual([]);
  });

  it("never say twink in the generated command list", () => {
    const cli = readFileSync(path.join(process.cwd(), "src", "generated", "cli.json"), "utf8");
    // `CharTwinkReport` is the model's name in the code.
    expect(cli.replaceAll(/forevertwinking|CharTwinkReport/gi, "")).not.toMatch(/twink/i);
  });
});
