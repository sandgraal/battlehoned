import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import m11Doctor from "../../fixtures/reports/doctor.json";
import hostileMarket from "../../fixtures/practice/hostile/market-history.json";
import hostileSnap from "../../fixtures/practice/hostile/snap-list.json";
import hostileState from "../../fixtures/practice/hostile/state-plan.json";
import hostileTrends from "../../fixtures/practice/hostile/log-practice-trends.json";
import marketRow from "../../fixtures/practice/sandbox/market-history.json";
import snapRow from "../../fixtures/practice/sandbox/snap-list.json";
import stateRow from "../../fixtures/practice/sandbox/state-plan.json";
import trendsRow from "../../fixtures/practice/sandbox/log-practice-trends.json";
import { Backups, DesiredState, Goals, Market, Store, Trends } from "@/components/practice/Views";
import { backupsView, marketView, stateView, trendsView } from "@/lib/practice";
import { readPracticeReport, type PracticeBodies, type PracticeKind } from "@/lib/practice-reports";

// Constructed hostile input (L8 allows it for this). First, every field of
// each real fixture body, at every depth (a list's first element standing
// for the list), replaced in turn by `{}`, `"x"`, `null` and `-1`: a body the
// shape check refuses is shown as unreadable; any other must map and render
// without throwing, its wrong field shown as missing. Then the hostile
// fixtures: control and format characters are shown as codes, never applied.

const BODIES: Partial<Record<PracticeKind, unknown>> = {
  "log practice-trends": trendsRow.body,
  "market history": marketRow.body,
  "state plan": stateRow.body,
  "snap list": snapRow.body,
  doctor: m11Doctor.body,
};

const okSnap = readPracticeReport("snap list", snapRow.body);
if (!okSnap) throw new Error("the snap list fixture must have its kind's shape");

type Path = (string | number)[];

function paths(v: unknown, depth: number, at: Path = []): Path[] {
  if (depth === 0 || typeof v !== "object" || v === null) return [];
  const out: Path[] = [];
  if (Array.isArray(v)) {
    if (v.length) {
      out.push([...at, 0]);
      out.push(...paths(v[0], depth - 1, [...at, 0]));
    }
    return out;
  }
  for (const [k, child] of Object.entries(v)) {
    out.push([...at, k]);
    out.push(...paths(child, depth - 1, [...at, k]));
  }
  return out;
}

function replaced(body: unknown, path: Path, value: unknown): unknown {
  const copy: unknown = structuredClone(body);
  let cur = copy as Record<string | number, unknown>;
  for (const step of path.slice(0, -1)) cur = cur[step] as Record<string | number, unknown>;
  const last = path[path.length - 1];
  if (last !== undefined) cur[last] = value;
  return copy;
}

function render(kind: PracticeKind, body: PracticeBodies[PracticeKind]): string {
  const views: ReactElement[] = [];
  switch (kind) {
    case "log practice-trends": {
      const v = trendsView(body as PracticeBodies["log practice-trends"]);
      views.push(<Trends view={v} />, <Goals view={v} />);
      break;
    }
    case "market history":
      views.push(<Market view={marketView(body as PracticeBodies["market history"])} />);
      break;
    case "state plan":
      views.push(<DesiredState view={stateView(body as PracticeBodies["state plan"])} />);
      break;
    case "snap list":
      views.push(<Backups view={backupsView(body as PracticeBodies["snap list"], null)} />);
      break;
    case "doctor": {
      const v = backupsView(okSnap as PracticeBodies["snap list"], body as PracticeBodies["doctor"]);
      views.push(<Backups view={v} />);
      if (v.store) views.push(<Store store={v.store} />);
      break;
    }
  }
  return views.map((v) => renderToStaticMarkup(v)).join("");
}

// These loop over every field of every report; under load the default 5 s is not enough.
vi.setConfig({ testTimeout: 60_000 });

describe("a wrongly typed field never crashes a page", () => {
  for (const kind of Object.keys(BODIES) as PracticeKind[]) {
    it(`${kind}: every field replaced by {}, "x", null or -1 maps and renders`, () => {
      const body = BODIES[kind];
      const all = paths(body, 7);
      expect(all.length).toBeGreaterThan(8);
      const failures: string[] = [];
      let rendered = 0;
      for (const path of all) {
        for (const value of [{}, "x", null, -1]) {
          const bent = readPracticeReport(kind, replaced(body, path, value));
          if (bent === null) continue; // shown as "could not be read"
          try {
            render(kind, bent);
            rendered += 1;
          } catch (e) {
            failures.push(`${path.join(".")} = ${JSON.stringify(value)}: ${(e as Error).message}`);
          }
        }
      }
      expect(failures).toEqual([]);
      expect(rendered).toBeGreaterThan(0);
    });
  }

  it("covers the fields deepest in each report", () => {
    const covered = (kind: PracticeKind, path: string) => paths(BODIES[kind], 7).some((p) => p.join(".") === path);
    expect(covered("log practice-trends", "rows.0.session.numbers.spells.0.value")).toBe(true);
    expect(covered("log practice-trends", "rows.0.grades.0.goal.metric")).toBe(true);
    expect(covered("market history", "books.0.items.0.points.0.low")).toBe(true);
    expect(covered("state plan", "files.0.drift.0.have")).toBe(true);
    expect(covered("snap list", "snapshots.0.id")).toBe(true);
  });
});

const UNSAFE = new RegExp("[\\u202e\\u0007\\r\\u2028]");

describe("hostile text is shown as codes, never applied", () => {
  const cases: [string, () => string][] = [
    [
      "log practice-trends",
      () => {
        const b = readPracticeReport("log practice-trends", hostileTrends.body);
        if (!b) throw new Error("shape");
        const v = trendsView(b);
        return renderToStaticMarkup(<Trends view={v} />) + renderToStaticMarkup(<Goals view={v} />);
      },
    ],
    [
      "market history",
      () => {
        const b = readPracticeReport("market history", hostileMarket.body);
        if (!b) throw new Error("shape");
        return renderToStaticMarkup(<Market view={marketView(b)} />);
      },
    ],
    [
      "state plan",
      () => {
        const b = readPracticeReport("state plan", hostileState.body);
        if (!b) throw new Error("shape");
        return renderToStaticMarkup(<DesiredState view={stateView(b)} />);
      },
    ],
    [
      "snap list",
      () => {
        const b = readPracticeReport("snap list", hostileSnap.body);
        if (!b) throw new Error("shape");
        return renderToStaticMarkup(<Backups view={backupsView(b, null)} />);
      },
    ],
  ];
  for (const [kind, html] of cases) {
    it(kind, () => {
      const out = html();
      expect(out).not.toMatch(UNSAFE);
      expect(out).toContain("⟨U+202E⟩");
      expect(out).toContain("⟨U+0007⟩");
    });
  }

  it("refuses to copy a restore command whose id holds one", () => {
    const b = readPracticeReport("snap list", hostileSnap.body);
    if (!b) throw new Error("shape");
    const out = renderToStaticMarkup(<Backups view={backupsView(b, null)} />);
    expect(out).toContain("Not copied: the text holds characters that are shown, not applied (U+202E, U+0007, U+000D, U+000A)");
  });
});
