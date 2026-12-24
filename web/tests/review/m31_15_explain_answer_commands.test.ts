// Probe from review of m31/15-no-raw-values; reproduces the Explorer's answer
// showing an `explain` view as an unquoted command (broken for the default
// install path, which has spaces), each command twice (a view and the hint
// for it), and "May battlehoned edit it?" answered "folder: —; ..." for a folder.
//   npx vitest run --config tests/review/vitest.config.ts
//
// Constructed: the shape and the words of `battlehoned explain --json`, run by
// the reviewer on a copy of the macos-70888 capture under a root whose name has
// spaces, as the default install path has ("/Applications/World of Warcraft").
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Answer } from "@/components/explorer/Answer";
import { explainAnswer } from "@/lib/explainanswer";

const ROOT = "/Applications/World of Warcraft";
const FILE = `${ROOT}/_forever_/WTF/Account/ACCOUNT/1/Name-Realm/SavedVariables/WowLab.lua`;

const fileResult = {
  query: "WTF/Account/ACCOUNT/1/Name-Realm/SavedVariables/WowLab.lua",
  result: { status: "classified", path: "WTF/Account/ACCOUNT/1/Name-Realm/SavedVariables/WowLab.lua", base: "flavor" },
  verdict: {
    level: "gate",
    label: "battlehoned can edit",
    words: "yes, through battlehoned's write gate only, with the client closed",
    server_label: null,
  },
  plain: { what: "What battlehoned's addon saved", written_by: "The game" },
  stat: { kind: "file", size: 43915, mtime: "2026-12-24T15:19:05.761935Z", mtime_ns: 1 },
  snapshot: { holds: null, created_at: null, differs: null },
  views: [{ command: ["sv", "dump"], params: {}, argv: ["sv", "dump", FILE, "--root", ROOT], does: "print this file's values as data" }],
  views_note: null,
  hints: [
    {
      command: `battlehoned sv dump '${FILE}' --root '${ROOT}'`,
      argv: ["sv", "dump", FILE, "--root", ROOT],
      shell: "posix",
      does: "print this file's values as data",
    },
  ],
  absent: false,
};

const folderResult = {
  query: "WTF",
  result: { status: "classified", path: "WTF", base: "flavor" },
  verdict: { level: "folder", label: "folder", words: "—; a folder, see the files in it", server_label: null },
  plain: { what: "This game version's settings and the data addons save", written_by: "The game" },
  stat: { kind: "folder", size: null, mtime: "2026-12-24T15:19:05.771138Z", mtime_ns: 1 },
  snapshot: null,
  views: [],
  views_note: null,
  hints: [],
  absent: false,
};

function shown(result: Record<string, unknown>): string {
  const answer = explainAnswer(result);
  if (!answer) throw new Error("not read as an explain answer");
  return renderToStaticMarkup(createElement(Answer, { answer, result }))
    // Only what the page shows, not the closed "Everything your computer answered".
    .replace(/<details class="explain"><summary>Everything[\s\S]*$/, "")
    .replace(/&#x27;/g, "'");
}

describe("the commands in the Explorer's answer", () => {
  it("positive control: the hint, quoted by the computer for its shell, is shown as it came", () => {
    expect(shown(fileResult)).toContain(`battlehoned sv dump '${FILE}' --root '${ROOT}'`);
  });

  it("never shows a command that splits the install path at its spaces", () => {
    expect(shown(fileResult)).not.toContain(`battlehoned sv dump ${FILE}`);
  });

  it("shows each command once", () => {
    expect(shown(fileResult).match(/battlehoned sv dump/g)?.length).toBe(1);
  });
});

describe("May battlehoned edit it?", () => {
  it("is not answered with the level's code and a dash for a folder", () => {
    expect(shown(folderResult)).not.toContain("folder: —");
  });
});
