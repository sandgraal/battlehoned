import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BackupList } from "@/components/backups/BackupList";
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
    expect(rows(row(1, "_some_game_", "before raid"))).toMatch(/before raid<\/strong>.*14 Dec 2026, 07:02 UTC · 173 KB/);
  });

  it("names the game in words when there is more than one", () => {
    const out = rows(row(1, "_some_game_"), row(2, "_other_"));
    expect(out).toContain("Some game · 173 KB");
    expect(out).toContain("Other · 173 KB");
    expect(out).not.toMatch(/_some_game_|_other_|45678/);
  });
});
