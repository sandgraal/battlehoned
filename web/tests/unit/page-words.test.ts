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
 */

const SRC = join(__dirname, "..", "..", "src");
const OLD = /twink|wow[-_ ]?lab|BG Companion|sandgraal\.|sandgraal's|sandgraal is|welcome to sandgraal/i;

/** [file or folder (a folder ends in /), what it may hold, why]. Each word is the code's, never a player's. */
const ALLOWED: [string, RegExp, string][] = [
  ["generated/", /./s, "made by scripts from the Python models and the best-item tables: the kind's stored name, and a record of the data"],
  ["lib/command.ts", /wowlab/, "the stored report kind, and the old command word that old reports still carry"],
  ["lib/bnetauth.ts", /wowlab-bnet:/, "part of each player's account hash; pinned by names.test.ts"],
  ["lib/playerstore.ts", /wowlab_bnet/, "the mark sign-in looks for on an account"],
  ["lib/addons.ts", /wowlab/, "the project's own addon under its first name"],
  ["components/sync/views.ts", /wowlab/, "a report from a release before the rename"],
  ["lib/site.ts", /wowlab-peach/, "the old address, which is the redirect's reason to exist"],
];

/** Words of the code that a player is never shown, taken out of every string first. */
const EVERYWHERE: [RegExp, string][] = [
  [/forevertwinking/gi, "somebody else's site, by its own name"],
  [/char twink/g, "the report kind as the database stores it; every shown name for it is `reportName` (lib/command.ts)"],
  [/twink-[a-z-]*/g, "a CSS class name"],
  [/(?<=@\/lib\/|\.\/)twink\w*/g, "the name of a module"],
  [/(?<=fixtures\/[\w/-]*\/|^|\/)(?:char-)?twink(?:-best)?(?=\.json|\/|$)|(?<=\/)char-twink/g, "a fixture's name, or the folder of the best-item tables"],
  [/^(?:#twink|twink|plan-twink|panel-char-twink|twink-all)$/g, "an anchor, a key or an id of the page's code"],
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

function strings(text: string, file: string): { text: string; line: number }[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: { text: string; line: number }[] = [];
  const add = (node: ts.Node, value: string) => out.push({ text: value, line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1 });
  const visit = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isJsxText(n)) add(n, n.text);
    else if (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) add(n, n.text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

function allowedFor(path: string): RegExp[] {
  return ALLOWED.filter(([p]) => (p.endsWith("/") ? path.startsWith(p) : path === p)).map(([, re]) => re);
}

describe("the words a page can show", () => {
  it("never say twink or the first name, but where a row of ALLOWED says why", () => {
    const found: string[] = [];
    for (const file of files(SRC)) {
      const path = relative(SRC, file).split("\\").join("/");
      const allowed = allowedFor(path);
      for (const s of strings(readFileSync(file, "utf8"), file)) {
        let rest = s.text;
        for (const [re] of EVERYWHERE) rest = rest.replace(re, "");
        for (const re of allowed) rest = rest.replace(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"), "");
        if (OLD.test(rest)) {
          found.push(`${path}:${s.line}: ${s.text.trim().slice(0, 100)}`);
        }
      }
    }
    expect(found).toEqual([]);
  });

  it("every row of ALLOWED is still needed", () => {
    for (const [path, re, why] of ALLOWED) {
      const hit = files(SRC).some((f) => {
        const rel = relative(SRC, f).split("\\").join("/");
        return (path.endsWith("/") ? rel.startsWith(path) : rel === path) && re.test(readFileSync(f, "utf8"));
      });
      expect(hit, `${path} (${why})`).toBe(true);
    }
  });
});
