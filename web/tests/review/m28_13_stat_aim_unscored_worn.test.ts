// Probe from review of m28/13-site-gaps-b; reproduces a stat aim counting an unscored worn item (stats unknown) as zero, so it claims a gain.
// Run: npx vitest run --config tests/review/m28_13_probe.config.ts
// Constructed rows (boundary case): the shapes planTwink reads, nothing else.
import { describe, expect, it } from "vitest";

import type { TwinkCandidate, TwinkView } from "@/lib/character";
import { DEFAULT_CHOICE, planTwink } from "@/lib/twinkplan";

const item = (itemId: number, score: number | null, amounts: Record<string, number>): TwinkCandidate => ({
  itemId,
  name: `Item ${String(itemId)}`,
  quality: "uncommon",
  itemLevel: 15,
  requiredLevel: 10,
  score,
  stats: "",
  icon: null,
  wowhead: null,
  source: null,
  worn: false,
  amounts,
  kinds: [],
  binds: true,
  suffixId: null,
  twoHand: false,
});

const viewWith = (worn: TwinkCandidate): TwinkView => ({
  bracket: 19,
  brackets: [19],
  weights: null,
  planner: null,
  words: null,
  upgrades: 0,
  totalGap: 0,
  notes: [],
  rows: [
    {
      slot: 8,
      slotName: "Feet",
      worn,
      best: item(2, 10, { stamina: 4 }),
      // As the demo fixture's "Willow Boots of the Owl": the worn item is unscored, its stats unknown.
      gap: worn.score === null ? null : 10 - worn.score,
      verdict: worn.score === null ? "unknown" : "upgrade",
      words: null,
      candidates: [item(2, 10, { stamina: 4 })],
    },
  ],
});

describe("stat aims and an unscored worn item", () => {
  it("positive control: a worn item with known stats gives a stamina gain", () => {
    const row = planTwink(viewWith(item(1, 3, { stamina: 1 })), { ...DEFAULT_CHOICE, aim: "survival" }, 19).rows[0];
    expect([row?.verdict, row?.gap]).toEqual(["upgrade", 3]);
  });

  it("does not claim a gain when the worn item's stats are unknown", () => {
    const row = planTwink(viewWith(item(1, null, {})), { ...DEFAULT_CHOICE, aim: "survival" }, 19).rows[0];
    // The score aim says "the worn item is not scored, so the gain is not known"; a stat aim must not invent +4.
    expect(row?.verdict).not.toBe("upgrade");
    expect(row?.gap).toBeNull();
  });
});
