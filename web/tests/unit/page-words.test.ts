import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * M30-15: no text a page can show says "twink" or the project's first name,
 * and none calls the app Sandgraal. This reads every string, template and bit
 * of JSX text in `src/`, comments and identifiers aside. The pages as
 * rendered (titles, metadata, share cards) are checked by
 * tests/e2e/words.spec.ts; this half catches a sentence on a page no test
 * renders.
 *
 * Every exception is one exact string in one file, with its reason, and a
 * second test fails when a row no string uses any more. Nothing is allowed by
 * a pattern, so `char twink: best` or `twink gear` in a file with a row still
 * fails.
 */

const SRC = join(__dirname, "..", "..", "src");
const OLD = /twink|wow[-_ ]?lab|BG Companion/i;
const SANDGRAAL = /sandgraal/i;
/** Somebody else's site, by its own name: taken out of a string first. */
const THEIR_SITE = /forevertwinking/gi;

/** [file, the exact string, why]. */
const EXACT: [string, string, string][] = [
  ["lib/command.ts", "wowlab", "the command as release 0.7.0 named it: reports and lines made then still say so"],
  ["lib/command.ts", "char twink", "the report kind as the database stores it; a player is shown `char upgrades`"],
  ["lib/addons.ts", "wowlab", "the project's own addon under its first name, which a player may still have installed"],
  ["lib/bnetauth.ts", "wowlab-bnet:", "part of each player's account hash; names.test.ts pins it"],
  ["lib/site.ts", "wowlab-peach.vercel.app", "the old address: kept to send visitors on and to accept sign-in on it"],
  ["lib/reports.ts", "char twink", "the stored report kind"],
  ["lib/syncwords.ts", "char twink", "the stored report kind"],
  ["app/c/[id]/page.tsx", "char twink", "the stored report kind, as a key"],
  ["app/c/[id]/readiness/page.tsx", "char twink", "the stored report kind, as a key"],
  ["app/c/[id]/simc/page.tsx", "char twink", "the stored report kind, as a key"],
  ["lib/home.ts", "char twink", "the stored report kind, as a key"],
  ["components/home/Yours.tsx", "char twink", "the stored report kind, as a key"],
  ["components/character/Gear.tsx", "#twink", "an anchor of the page; the address bar shows it, no sentence does"],
  ["components/character/Gear.tsx", "plan-twink", "the page's own id"],
  ["components/character/Gear.tsx", "twink", "a key of the page's code"],
  ["components/character/Gear.tsx", "panel-char-twink", "the page's own id, after the stored kind"],
  ["components/character/Gear.tsx", "twink-all", "a key of the page's code"],
  ["components/character/Gear.tsx", "twink-slot-", "the start of a CSS class"],
  ["components/character/Gear.tsx", "twink-", "the start of a CSS class"],
  ["components/character/Gear.tsx", "twink-picked-title", "an id of the page's code"],
  ["lib/characters.ts", "level-30/char-twink", "the name of a fixture, the way it is kept"],
  ["lib/characters.ts", "reports/char-twink", "the name of a fixture, the way it is kept"],
  ["lib/characters.ts", "sourced/char-twink", "the name of a fixture, the way it is kept"],
  ["lib/twinkTable.ts", "twink-best", "the folder of the generated best-item tables"],
  ["lib/site.ts", "sandgraal/battlehoned", "the owner's GitHub name, in the repository's address"],
  ["lib/characters.ts", "sandgraal-rizzen", "the demo character's id"],
  ["lib/characters.ts", "30 · Sandgraal", "a demo character, named in its menu"],
  ["lib/characters.ts", "13 · Sandgraal", "a demo character, named in its menu"],
  ["lib/practice-reports.ts", "sandgraal-rizzen", "the demo character's id"],
  ["lib/practice-reports.ts", "sandgraal-rizzen-13", "the demo character's id"],
  ["lib/practice-reports.ts", "sandgraal-rizzen-first-sync", "the demo character's id"],
  // M30-21: his name as the speaker of his lines, and his story. Nowhere else.
  ["lib/sandgraal.ts", "Sandgraal", "the speaker of his lines"],
  ["lib/sandgraal.ts", "/sandgraal", "the address of the story page"],
  ["lib/sandgraal.ts", "Sandgraal's story", "the story page's title"],
  ["lib/sandgraal.ts", "Sandgraal died once, and he hadn't backed anything up.", "the story, on its own page"],
  ["app/search/example/page.tsx", "Sandgraal", "the demo character's name"],
  ["components/addons/MergeForm.tsx", "Rizzen/Sandgraal", "a character's folder, as an example"],
];

/** A CSS class: `twink`, `twink-row`. Only in the value of a `className`. */
const CSS_CLASS = /^twink(?:-[a-z]+)*$/;

interface Piece {
  text: string;
  line: number;
  inClassName: boolean;
}

function pieces(text: string, file: string): Piece[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: Piece[] = [];
  const visit = (n: ts.Node) => {
    let value: string | null = null;
    // The name of a module is never shown.
    const isModule = ts.isStringLiteral(n) && (ts.isImportDeclaration(n.parent) || ts.isExportDeclaration(n.parent));
    if (!isModule && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isJsxText(n))) value = n.text;
    else if (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) value = n.text;
    if (value !== null) {
      let inClassName = false;
      for (let p: ts.Node = n; !ts.isSourceFile(p); p = p.parent) {
        if (ts.isJsxAttribute(p) && p.name.getText() === "className") inClassName = true;
      }
      out.push({ text: value, line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, inClassName });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** What is wrong in one file, and which EXACT rows it used. */
function problems(path: string, text: string, used = new Set<number>()): string[] {
  const found: string[] = [];
  for (const piece of pieces(text, path)) {
    const row = EXACT.findIndex(([p, s]) => p === path && s === piece.text);
    if (row >= 0) {
      used.add(row);
      continue;
    }
    let rest = piece.text.replace(THEIR_SITE, "");
    if (piece.inClassName) rest = rest.split(/\s+/).filter((t) => !CSS_CLASS.test(t)).join(" ");
    if (OLD.test(rest) || SANDGRAAL.test(rest)) found.push(`${path}:${piece.line}: ${piece.text.trim().slice(0, 100)}`);
  }
  return found;
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

/** `generated/` is made by scripts from the Python models and the best-item tables; the pages built from it are read by words.spec.ts. */
const scanned = () => files(SRC).map((f) => ({ f, path: relative(SRC, f).split("\\").join("/") })).filter((x) => !x.path.startsWith("generated/"));

describe("the words a page can show", () => {
  it("never say twink, the first name, or Sandgraal for the app, but where a row of EXACT says why", () => {
    const found = scanned().flatMap(({ f, path }) => problems(path, readFileSync(f, "utf8")));
    expect(found).toEqual([]);
  });

  it("every row of EXACT is a string some file still has", () => {
    const used = new Set<number>();
    for (const { f, path } of scanned()) problems(path, readFileSync(f, "utf8"), used);
    const idle = EXACT.filter((_, i) => !used.has(i)).map(([p, s, why]) => `${p}: ${JSON.stringify(s)} (${why})`);
    expect(idle).toEqual([]);
  });

  // Constructed, each in a file that has a row of its own, so that a row cannot hide a neighbour.
  it.each([
    ["app/page.tsx", "<p>Gear for twinks</p>"],
    ["app/page.tsx", 'const x = "twink";'],
    ["app/page.tsx", "const x = `twink ${y}`;"],
    ["app/page.tsx", 'const x = "twink-detail";'],
    ["app/page.tsx", 'const x = "char twink";'],
    ["app/c/[id]/page.tsx", 'const x = "char twink: the best";'],
    ["app/c/[id]/page.tsx", 'const x = "see char twink";'],
    ["components/character/Gear.tsx", 'const x = "twink gear";'],
    ["components/character/Gear.tsx", 'const x = "Plan your twink-all";'],
    ["components/character/Gear.tsx", 'const x = <p className="muted">twink-row</p>;'],
    ["components/character/Gear.tsx", 'const x = <p className="twink-Row">x</p>;'],
    ["lib/command.ts", 'const x = "run wowlab sync";'],
    ["lib/command.ts", 'const x = "WowLab";'],
    ["lib/addons.ts", 'const x = "install wowlab";'],
    ["lib/addons.ts", "const x = `wowlab ${y}`;"],
    ["lib/playerstore.ts", 'const x = "wowlab_bnet";'],
    ["components/sync/views.ts", 'const x = "wowlab";'],
    ["app/page.tsx", 'const x = "BG Companion";'],
    ["app/page.tsx", "<h1>Welcome to Sandgraal</h1>"],
    ["app/page.tsx", 'const x = "Sandgraal helps you";'],
    ["lib/characters.ts", 'const x = "Sandgraal, your companion";'],
  ])("fails on %s: %s", (path, code) => {
    expect(problems(path, code)).not.toEqual([]);
  });

  it("allows a CSS class only in a className, and somebody else's site by its own name", () => {
    expect(problems("components/character/Gear.tsx", '<div className="twink-row v-better">x</div>')).toEqual([]);
    expect(problems("app/page.tsx", "<a>Plan it on ForeverTwinking</a>")).toEqual([]);
  });
});
