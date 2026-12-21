import { describe, expect, it } from "vitest";

import { getTemplate, levelTimeline, parseTemplate, type RotationTemplate } from "../src/index";

function template(specId: number): RotationTemplate {
  const found = getTemplate(specId);
  if (found === undefined) throw new Error(`no template for spec ${specId}`);
  return found;
}

describe("levelTimeline", () => {
  it("orders level unlocks ascending, then the talent-gated spells", () => {
    const entries = levelTimeline(template(70)); // Retribution
    const levelEntries = entries.filter((e) => !e.talent);
    const talentEntries = entries.filter((e) => e.talent);

    // Level unlocks come first, and are sorted by level ascending.
    const levels = levelEntries.map((e) => e.unlockLevel);
    expect(levels).toEqual([...levels].sort((a, b) => (a ?? 0) - (b ?? 0)));
    // Retribution learns spells at levels 1, 3 and 10 (35395, 20271, 85256).
    expect(levels[0]).toBe(1);
    expect(levelEntries[0]!.spellId).toBe(35395);
    expect(levels).toContain(10);

    // Every talent entry has a null level and sorts after the level entries.
    for (const e of talentEntries) expect(e.unlockLevel).toBeNull();
    const firstTalentIndex = entries.findIndex((e) => e.talent);
    const lastLevelIndex = entries.map((e) => e.talent).lastIndexOf(false);
    expect(firstTalentIndex).toBeGreaterThan(lastLevelIndex);
  });

  it("lists each spell once, taking its lowest unlock across groups", () => {
    for (const specId of [70, 72, 63]) {
      const entries = levelTimeline(template(specId));
      const ids = entries.map((e) => e.spellId);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("marks a granted talent line as granted, and a null unlock is always talent", () => {
    const entries = levelTimeline(template(70));
    // 24275 (Judgment) sits on a granted node in the Retribution template.
    const granted = entries.find((e) => e.spellId === 24275);
    expect(granted?.talent).toBe(true);
    expect(granted?.granted).toBe(true);

    for (const e of entries) {
      expect(e.unlockLevel === null).toBe(e.talent);
    }
  });

  it("draws only from the level-filtered groups (priority, aoe, cooldowns, stub)", () => {
    // A synthetic template: a level line, a talent line, an AoE line and a
    // cooldown line, with an everyClick that must NOT appear on the timeline.
    const raw: RotationTemplate = parseTemplate({
      specId: 70,
      gameVersion: "12.1.0",
      author: "test",
      sources: [],
      minTemplateLevel: 10,
      everyClick: [{ line: "/startattack", provenance: "author" }],
      priority: [
        {
          spellId: 100,
          role: "filler",
          provenance: "author",
          unlock: { kind: "level", level: 12 },
        },
        {
          spellId: 200,
          role: "spender",
          provenance: "author",
          unlock: { kind: "talent", traitNodeId: 999 },
        },
      ],
      aoe: [
        {
          spellId: 300,
          role: "filler",
          provenance: "author",
          unlock: { kind: "level", level: 5 },
        },
      ],
      cooldowns: [
        {
          spellId: 400,
          reason: "burst",
          provenance: "author",
          unlock: { kind: "level", level: 40 },
        },
      ],
    });
    const ids = levelTimeline(raw).map((e) => e.spellId);
    expect(ids).toEqual([300, 100, 400, 200]); // 300@5, 100@12, 400@40, then talent 200
  });
});
