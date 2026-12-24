import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { CharTwinkReport } from "@/generated/reports";
import type { LookupItem, LookupView } from "@/lib/blizzard";
import { lookupReport } from "@/lib/lookupReadiness";
import { nextSteps, readinessView, shownSlot } from "@/lib/readiness";
import { loadTable } from "@/lib/twinkTable";

// The site's tables against what the local `battlehoned char upgrades` computes, from
// outside the generator (M26-31 review). Two kinds of evidence:
//
// 1. fixtures/twink-parity/*.json: what Python computes (scripts/dump_twink_parity.py,
//    with the CLI's config and slot table) over the recorded wago.tools tables of
//    1.60.1.71542, byte copies of battlehoned's cache, for three CONSTRUCTED
//    characters (a class, race and level with no gear); and, in steps-cases.json,
//    the next steps and hands of constructed panels.
// 2. fixtures/character/level-30/char-twink.json: a REAL `char twink --json`
//    of the captured warlock (build 1.60.1.70888), whose worn items' scores
//    must be the site's.

const DIR = path.join(process.cwd(), "fixtures", "twink-parity");

const NEXT_STEPS = 5;

interface Steps {
  steps: [number, number, number | null, boolean][];
  hands: Record<string, number | null>;
  notes?: Record<string, string>;
}

/** The site's steps in the dump's shape, with the item each upgraded hand's step names. */
function stepsOf(report: CharTwinkReport, hands: Steps["hands"]) {
  const steps = nextSteps(readinessView(report));
  return {
    // Python keeps the first few (`twink.NEXT_STEPS`); the site keeps all.
    steps: steps.slice(0, NEXT_STEPS).map((s) => [s.slot, s.item.itemId, s.also?.slot ?? null, s.another]),
    hands: Object.fromEntries(
      Object.keys(hands).map((slot) => [slot, steps.find((s) => s.slot === Number(slot))?.item.itemId ?? null]),
    ),
  };
}

interface Dump extends Steps {
  build: string;
  class_file: string;
  class_id: number;
  race_id: number;
  bracket: number;
  weights_name: string;
  planner: string | null;
  slots: { slot: number; candidates: [number, number | null, number, number][] }[];
}

function view(level: number, items: LookupItem[]): LookupView {
  return { name: "Constructed", level, classId: null, raceId: null, items } as unknown as LookupView;
}

describe("the site's lists are the CLI's, for three constructed characters", () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".json") && f !== "steps-cases.json");
  it("has the three samples", () => {
    expect(files).toHaveLength(3);
  });
  it.each(files)("%s", (file) => {
    const d = JSON.parse(readFileSync(path.join(DIR, file), "utf8")) as Dump;
    const table = loadTable(d.class_id, d.race_id, { brackets: [d.bracket], itemIds: [], builds: [d.build] });
    const scope = table.builds[d.build]?.scopes[0];
    expect(scope).toBeDefined();
    if (!scope) return;
    expect(scope.weights_name).toBe(d.weights_name);
    const report = lookupReport(view(d.bracket, []), [], d.build, scope, d.bracket, "asked", table);
    expect(report.twink.planner).toBe(d.planner);
    const got = report.twink.slots.map((s) => ({
      slot: s.slot,
      candidates: s.candidates.map((c) => [c.item_id, c.suffix?.id ?? null, c.score, c.required_level]),
    }));
    expect(got).toEqual(d.slots);
    expect(got.some((s) => s.candidates.length > 0)).toBe(true);
    expect(stepsOf(report, d.hands)).toEqual({ steps: d.steps, hands: d.hands });
    expect(d.steps.length).toBeGreaterThan(0);
  });
});

/** What the site's two hand rows say, without the final period the CLI leaves off. */
function notesOf(report: CharTwinkReport) {
  const view = readinessView(report);
  const said = view.slots.filter((s) => s.slot === 16 || s.slot === 17).map((s) => [String(s.slot), shownSlot(view, s).note] as const);
  return Object.fromEntries(said.flatMap(([slot, note]) => (note ? [[slot, note.replace(/\.$/, "")]] : [])));
}

describe("the site's next steps and hands are Python's, for constructed panels", () => {
  const cases = JSON.parse(readFileSync(path.join(DIR, "steps-cases.json"), "utf8")) as (Steps & {
    name: string;
    report: CharTwinkReport;
  })[];
  it.each(cases)("$name", (c) => {
    expect(c.steps.length).toBeGreaterThan(0);
    expect(stepsOf(c.report, c.hands)).toEqual({ steps: c.steps, hands: c.hands });
    expect(notesOf(c.report)).toEqual(c.notes);
  });
});

describe("the site scores the worn items of a real `char twink --json` as the CLI did", () => {
  const raw = JSON.parse(
    readFileSync(path.join(process.cwd(), "fixtures", "character", "level-30", "char-twink.json"), "utf8"),
  ) as { body: { twink: { class_file: string; race_id: number; tables_build: string; slots: { worn: { item_id: number | null; score: number | null; suffix: unknown; required_level: number | null } | null }[] } } };
  const t = raw.body.twink;
  it("same score and required level for each scored item", () => {
    const worn = t.slots.flatMap((s) => (s.worn && s.worn.item_id !== null ? [s.worn] : []));
    const ids = worn.map((w) => w.item_id as number);
    const table = loadTable(9, t.race_id, { brackets: [], itemIds: ids, builds: [t.tables_build] });
    const items = table.builds[t.tables_build]?.scopes[0]?.items ?? {};
    let checked = 0;
    for (const w of worn) {
      if (w.score === null || w.suffix !== null) continue;
      const mine = items[String(w.item_id)];
      expect(mine, `item ${w.item_id}`).toBeDefined();
      expect(mine?.score).toBe(w.score);
      expect(mine?.required_level).toBe(w.required_level);
      checked += 1;
    }
    expect(checked).toBeGreaterThanOrEqual(5);
  });
});
