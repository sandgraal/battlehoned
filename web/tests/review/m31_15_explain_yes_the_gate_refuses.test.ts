// Probe from review of m31/15-no-raw-values; reproduces "May battlehoned edit
// it?" answered "Yes" for a file the write gate refuses (`restorable: false`):
// an `.exe` or a reserved name such as `CON.blp` under `Interface/`, where the
// file map's row says "gate". The site reads only the level.
//   npx vitest run --config tests/review/vitest.config.ts
//
// Constructed: the verdicts `battlehoned explain --json` gave the reviewer for
// files made in a copy of the macos-70888 capture (Interface/Icons/a.exe,
// Interface/Icons/CON.blp, Fonts/FRIZQT__.TTF).
import { describe, expect, it } from "vitest";

import { explainAnswer } from "@/lib/explainanswer";

const WORDS =
  "yes, through battlehoned's write gate only, with the client closed; unsupported by Blizzard, a patch can reset it";

function may(path: string, restorable: boolean): string {
  const answer = explainAnswer({
    query: path,
    result: { status: "classified", path, base: "flavor" },
    verdict: {
      level: "gate",
      restorable,
      server_may_replace: false,
      sync_may_restore: false,
      words: WORDS,
      label: "battlehoned can edit",
      server_label: null,
      link: false,
      placeholder: false,
    },
    plain: { what: "A file that replaces part of the game's interface", written_by: "You" },
    stat: { kind: "file", size: 1, mtime: "2026-12-24T15:19:05Z", mtime_ns: 1 },
    snapshot: { holds: null, created_at: null, differs: null },
    views: [],
    views_note: null,
    hints: [],
    absent: false,
  });
  if (!answer) throw new Error("not read as an explain answer");
  return answer.may;
}

describe("May battlehoned edit it? for a file at a gate row", () => {
  it("positive control: a file the gate writes is a Yes", () => {
    expect(may("Fonts/FRIZQT__.TTF", true)).toMatch(/^Yes/);
  });

  it("is not a Yes for a file the gate refuses to write", () => {
    expect(may("Interface/Icons/a.exe", false)).not.toMatch(/^Yes/);
    expect(may("Interface/Icons/CON.blp", false)).not.toMatch(/^Yes/);
  });
});
