import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LiveMatches } from "@/components/LiveRecaps";
import { StatusBadge } from "@/components/StatusBadge";
import type { SnapListReport } from "@/generated/reports";
import { backupsView } from "@/lib/practice";
import type { LiveRecap } from "@/lib/live";

describe("a match's state on a public recap, /live and /me (M31-12)", () => {
  it("is named only while the match is still being saved", () => {
    expect(renderToStaticMarkup(<StatusBadge status="final" />)).toBe("");
    const html = renderToStaticMarkup(<StatusBadge status="provisional" />);
    expect(html).toContain(">Still being saved<");
    expect(html).not.toContain("Provisional");
  });

  it("says killing blows in full, in the singular and the plural", () => {
    const recap = (n: number) =>
      ({
        id: `id-${n}`,
        match_id: `m-${n}`,
        map: "Constructed Gulch",
        result: "win",
        status: "final",
        player: null,
        bracket: null,
        duration_s: 600,
        started_at: "2026-12-14T07:02:00Z",
        stats: { damage: 1, healing: 0, killing_blows: n, deaths: 1 },
      }) as unknown as LiveRecap;
    const html = renderToStaticMarkup(<LiveMatches setup={{ kind: "off", reason: "demo" }} initial={[recap(1), recap(3)]} />);
    expect(html).toContain("1 killing blow ·");
    expect(html).toContain("3 killing blows ·");
    expect(html).not.toMatch(/\d KB\b|Provisional|Final\b/);
  });
});

describe("the game a backup names (M31-12)", () => {
  it("writes the test realm as players do", () => {
    const snap = (folder: string, n: number) => ({ id: `s${n}`, flavor_folder: folder, bytes: 1, files: 1 });
    const view = backupsView(
      { snapshots: [snap("_ptr_", 1), snap("_classic_ptr_", 2), snap("_xptr_", 3)], damaged: [] } as unknown as SnapListReport,
      null,
    );
    expect(view.snapshots.map((s) => s.game).sort()).toEqual(["Classic PTR", "PTR", "Second PTR"]);
  });
});
