import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import logRow from "../../fixtures/reports/log-practice.json";
import trendsRow from "../../fixtures/practice/sandbox/log-practice-trends.json";
import { Segments } from "@/components/practice/Segments";
import type { PracticeReport, PracticeTrendsReport } from "@/generated/reports";
import { PLAN_KINDS } from "@/lib/plans";
import { goalChoices } from "@/lib/practice";
import { keepSegment, PRACTICE_BODIES_FIT, removeGoal, setGoal } from "@/lib/practice-plans";
import { compareSegments, isPracticeBody, logSeconds, segmentsView } from "@/lib/practice-segments";

/** The value, or a failed test. */
function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error("missing");
  return v;
}

const report = logRow.body as unknown as PracticeReport;
const first = must(report.segments[0]);

/** Constructed: a second segment, since the captured log holds one. */
const two = {
  ...report,
  segments: [
    first,
    { ...first, index: 3, start: "4/1/2026 02:20:00.000-4", end: "4/1/2026 02:20:30.000-4", seconds: 30, casts: 12, damage: 150 },
  ],
};

describe("the segments of the synced log practice report", () => {
  it("reads the fixture's segment, with its rates", () => {
    const view = segmentsView(report);
    expect(isPracticeBody(logRow.body)).toBe(true);
    expect(view.file).toBe("WoWCombatLog-040126_021630.txt");
    expect(view.segments).toHaveLength(1);
    expect(view.segments[0]).toMatchObject({ index: 1, clock: "02:16:35", day: "4/1/2026", casts: 6, damage: 180 });
    expect(view.segments[0]?.castsPerMinute).toBeCloseTo((6 * 60) / 26.078);
    expect(view.segments[0]?.targets).toEqual(["Vampiric Duskbat"]);
  });

  it("reads a log time with its offset, and guesses nothing without a year", () => {
    expect(logSeconds("4/1/2026 02:16:35.890-4")).toBeCloseTo(Date.UTC(2026, 3, 1, 6, 16, 35) / 1000 + 0.89);
    expect(logSeconds("4/1/2026 02:16:35.890+5:30")).toBeCloseTo(Date.UTC(2026, 2, 31, 20, 46, 35) / 1000 + 0.89);
    expect(logSeconds("4/1 02:16:35.890")).toBeNull();
  });

  it("compares the fixture's segment with another", () => {
    const [a, b] = segmentsView(two).segments;
    expect(compareSegments(must(a), must(b))).toEqual([
      { label: "Length", base: "26.1 s", other: "30.0 s", change: "+3.9" },
      { label: "Casts", base: "6", other: "12", change: "+6" },
      { label: "Casts a minute", base: "13.8", other: "24.0", change: "+10.2" },
      { label: "Damage", base: "180", other: "150", change: "-30" },
      { label: "Damage a second", base: "6.9", other: "5.0", change: "-1.9" },
    ]);
  });

  it("draws the compare of the newest two, and says one segment cannot be compared", () => {
    const html = renderToStaticMarkup(<Segments view={segmentsView(two)} />);
    expect(html).toContain('data-testid="compare-table"');
    expect(html).toContain("--with 1");
    expect(renderToStaticMarkup(<Segments view={segmentsView(report)} />)).toContain('data-testid="compare-needs-two"');
  });
});

describe("practice changes", () => {
  it("are live plan kinds, and their bodies fit the generated plans", () => {
    expect(PLAN_KINDS).toContain("practice_save");
    expect(PLAN_KINDS).toContain("practice_goal");
    expect(PRACTICE_BODIES_FIT).toEqual({ practice_save: true, practice_goal: true });
  });

  it("keeps a segment by the log's own number", () => {
    expect(keepSegment("WoWCombatLog-040126_021630.txt", 3, 10, " opener ")).toEqual({
      ok: true,
      body: { file: "WoWCombatLog-040126_021630.txt", segment: 3, gap: 10, since: null, until: null, label: "opener" },
      words: ["uv", "run", "wowlab", "log", "practice-save", "--segment", "3", "--file=WoWCombatLog-040126_021630.txt", "--label=opener"],
    });
    expect(keepSegment("x.txt", 1, 10, "a\u202eb").ok).toBe(false);
    expect(keepSegment(null, 1, 10, "").ok).toBe(false);
  });

  it("sets a goal as practice-goal set takes it, the target as typed without its unit", () => {
    const { metrics, goals } = goalChoices(trendsRow.body as unknown as PracticeTrendsReport);
    const busy = must(metrics.find((m) => m.metric === "gcd-busy"));
    expect(setGoal(busy, "95%", "ignored")).toEqual({
      ok: true,
      body: { metric: "gcd-busy", spell: null, target: "95" },
      words: ["uv", "run", "wowlab", "log", "practice-goal", "set", "gcd-busy", "95"],
    });
    expect(setGoal(busy, "101", "").ok).toBe(false);
    expect(setGoal(busy, "--yes", "").ok).toBe(false);
    const uptime = must(metrics.find((m) => m.metric === "uptime"));
    expect(setGoal(uptime, "90", "").ok).toBe(false);
    expect(setGoal(uptime, "90", "Rend")).toMatchObject({ body: { spell: "Rend", target: "90" } });
    expect(goals).toHaveLength(3);
    expect(removeGoal(must(goals[0]).metric, must(goals[0]).spell)).toMatchObject({ ok: true, body: { target: null } });
    expect(removeGoal("uptime", "a\u0007b").ok).toBe(false);
  });
});
