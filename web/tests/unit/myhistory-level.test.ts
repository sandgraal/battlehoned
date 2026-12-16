import { describe, expect, it } from "vitest";

import { buildHistory } from "@/lib/history";
import { summaryOf } from "@/lib/myhistory";

// Constructed: matches rows as the database returns them. A match sent with
// its level marked unknown (M26-42) has a null level and a null bracket.

const CHARACTER_ID = "5d1c2b7e-0000-4000-8000-000000000001";

function row(id: string, level: number | null, bracket: string | null) {
  return {
    id,
    character_id: CHARACTER_ID,
    match_id: id.replace(/-/g, "").padEnd(64, "a"),
    map_name: "Warsong Gulch",
    bracket,
    level,
    started_at: "2026-12-13T21:04:00Z",
    duration_seconds: 600,
    result: "win",
    status: "final",
    damage: 1,
    healing: 0,
    killing_blows: 1,
    deaths: 0,
    classes: [],
    opponents: [],
  };
}

const characters = new Map([
  [CHARACTER_ID, { id: CHARACTER_ID, name: "Tinkerspark", realm: "Demo", class_name: "Mage", level: 29 }],
]);

describe("a match with an unknown level in the player's history", () => {
  it("keeps its level unknown, not the character's level now, and has its own bucket", () => {
    const known = summaryOf(row("0b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a", 29, null), characters);
    const unknown = summaryOf(row("0b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7b", null, null), characters);
    expect(known?.summary.player.level).toBe(29);
    expect(unknown?.summary.player.level).toBeNull();
    expect(unknown?.summary.bracket).toBe("Bracket unknown");
    if (!known || !unknown) throw new Error("rows not read");
    const history = buildHistory([known.summary, unknown.summary]);
    const labels = history.byBracket.map((b) => b.key);
    expect(labels).toContain("Level 29");
    expect(labels).toContain("Bracket unknown");
  });
});
