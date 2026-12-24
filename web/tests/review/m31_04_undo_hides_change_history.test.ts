// Probe from review of m31/04-backups-page; reproduces the change history (and
// its "could not be read" warning) vanishing from /backups once an undo was
// applied or a newer change was made: "Changes and undo" was shown whenever
// the report had a store; merged into "Undo the last change", it renders only
// in two of the four branches.
//   npx vitest run --config tests/review/vitest.config.ts
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { UndoLast } from "@/components/backups/BackupActions";

const last = { id: "0000000001-d08d8161", label: "", state: "done" };
const history = createElement("p", { "data-testid": "probe-history" }, "The change history could not be read.");

function undo(props: { undone?: string | null; newer?: string | null }): string {
  return renderToStaticMarkup(createElement(UndoLast, { last, history, ...props }));
}

describe("the change history beside Undo the last change", () => {
  it("positive control: shown when the last change can be undone", () => {
    expect(undo({})).toContain("could not be read");
  });

  it("is still shown after that change was undone", () => {
    expect(undo({ undone: "14 Dec 2026, 07:02 UTC" })).toContain("could not be read");
  });

  it("is still shown when a newer change was made", () => {
    expect(undo({ newer: "14 Dec 2026, 07:02 UTC" })).toContain("could not be read");
  });
});
