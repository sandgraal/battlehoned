import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BackupList } from "@/components/backups/BackupList";
import { UndoLast } from "@/components/backups/BackupActions";
import { listingSaid } from "@/components/backups/backupPlans";
import { Store } from "@/components/practice/Views";
import { backupsView } from "@/lib/practice";
import type { SnapListReport } from "@/generated/reports";

// M31-04: a backup is its date or label, size and file count. The game version
// is named in words, and only where the backups are of more than one.

const row = (n: number, folder: string, label = "") => ({
  id: `20261214T07023${n}.000000Z-d08d816${n}`,
  created_at: "2026-12-14T07:02:00Z",
  label,
  flavor_folder: folder,
  flavor_version: "1.2.3.45678",
  client_running: false,
  files: 31,
  bytes: 177635,
});

/** What a player reads of the list: each row, without the terminal block under it. */
function rows(...snapshots: ReturnType<typeof row>[]): string {
  const view = backupsView({ snapshots, damaged: [] } as unknown as SnapListReport, null);
  const html = renderToStaticMarkup(<BackupList view={view} plans={[]} />);
  return html.slice(0, html.indexOf('data-testid="in-terminal"'));
}

describe("a backup in the list", () => {
  it("is its date, size and files when it has no label", () => {
    const out = rows(row(1, "_some_game_"));
    expect(out).toContain("Backup of 14 Dec 2026, 07:02 UTC");
    expect(out).toContain("173 KB · 31 files");
    expect(out).not.toMatch(/Some game|_some_game_|45678|d08d8161/);
  });

  it("keeps its label, with the date beside it", () => {
    expect(rows(row(1, "_some_game_", "before raid"))).toMatch(/before raid<\/strong>.*14 Dec 2026, 07:02 UTC<\/time> · 173 KB/);
  });

  it("adds the seconds to two that would read the same, and only to them", () => {
    const at = (n: number, created_at: string) => ({ ...row(n, "_some_game_"), created_at });
    const out = rows(at(1, "2026-12-14T07:02:33Z"), at(2, "2026-12-14T07:02:46Z"), at(3, "2026-12-14T09:00:05Z"));
    expect(out).toContain("Backup of 14 Dec 2026, 07:02:33 UTC");
    expect(out).toContain("Backup of 14 Dec 2026, 07:02:46 UTC");
    expect(out).toContain("Backup of 14 Dec 2026, 09:00 UTC");
    expect(out.match(/The newest is first/g)).toHaveLength(1);
  });

  it("says one file and one other in the singular", () => {
    expect(listingSaid({ id: "x", paths: ["a"], skipped: 1 })).toBe(
      "1 file in the list; 1 other (links or unusable names) cannot be picked.",
    );
    expect(listingSaid({ id: "x", paths: ["a", "b"], skipped: 0 })).toBe("2 files in the list.");
  });

  it("names the game in words when there is more than one", () => {
    const out = rows(row(1, "_some_game_"), row(2, "_other_"));
    expect(out).toContain("Some game · 173 KB");
    expect(out).toContain("Other · 173 KB");
    expect(out).not.toMatch(/_some_game_|_other_|45678/);
  });
});

describe("the change history", () => {
  const store = {
    transactions: "3 changes",
    last: { label: "constructed change", state: "done", created: "2026-12-14T07:02:00Z" },
    journalError: null,
  };

  it("names the last change, unless the text beside it does or a newer one was made", () => {
    expect(renderToStaticMarkup(<Store store={store} />)).toContain("The last one: ");
    expect(renderToStaticMarkup(<Store store={store} named />)).not.toContain("constructed change");
    const behind = renderToStaticMarkup(<Store store={store} behind />);
    expect(behind).toContain("3 changes made before that.");
    expect(behind).not.toContain("constructed change");
  });
});

describe("the change the undo section names", () => {
  const said = (label: string, undone: string | null) =>
    renderToStaticMarkup(<UndoLast last={{ id: "0000000001-d08d8161", label, state: "done" }} undone={undone} />)
      .replace(/<[^>]+>/g, "");

  it("reads as a sentence with and without a label, before an undo", () => {
    expect(said("", null)).toContain("The last change, which has no label, is done. If a newer change");
    expect(said("constructed change", null)).toContain("The last change was constructed change (done). If a newer");
  });

  it("and after one", () => {
    expect(said("", "today")).toContain("That change, which has no label, was undone on your computer today.");
    expect(said("constructed change", "today")).toContain("The change constructed change was undone on your computer today.");
  });
});
