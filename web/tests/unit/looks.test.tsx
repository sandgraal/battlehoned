import { readdirSync } from "node:fs";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import listRow from "../../fixtures/reports/looks-list.json";
import { LooksBook } from "@/components/looks/LooksBook";
import {
  compareLooks,
  draftOf,
  draftProblems,
  readLooks,
  savePlanBody,
  saveWords,
  type SavedLookView,
} from "@/components/looks/looks";
import { readPlan } from "@/lib/plans";

/** The value, or a failed test. */
function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error("missing");
  return v;
}

const fixture = must(readLooks(listRow.body).looks[0]);
/** Constructed: the fixture's look with one option changed, one dropped and one added. */
const other: SavedLookView = { ...fixture, name: "other", bodyType: 1, choices: [[1, 2], [3, 5], [6, 7]] };

describe("saved looks", () => {
  it("reads the fixture", () => {
    expect(fixture).toEqual({
      name: "constructed-look",
      raceId: 1,
      bodyType: 0,
      classId: 1,
      choices: [[1, 2], [3, 4]],
      build: "1.60.1.70888",
    });
  });

  it("compares as looks compare does", () => {
    expect(compareLooks(fixture, fixture)).toMatchObject({
      sameRace: true,
      sameBodyType: true,
      sameClass: true,
      same: [{ option: 1, choice: 2 }, { option: 3, choice: 4 }],
      different: [],
    });
    expect(compareLooks(fixture, other)).toEqual({
      sameRace: true,
      sameBodyType: false,
      sameClass: true,
      same: [{ option: 1, choice: 2 }],
      different: [
        { option: 3, a: 4, b: 5 },
        { option: 6, a: null, b: 7 },
      ],
    });
  });

  it("renders the list and the compare", () => {
    const html = renderToStaticMarkup(<LooksBook id="x" looks={[fixture, other]} />);
    expect(html).toContain("constructed-look");
    expect(html).toContain("Human (1)");
    expect(html).toContain("Warrior (1)");
    expect(html).toContain('href="/c/x#model"');
    expect(html).not.toContain("<img");
  });

  it("turns an edit into a looks_save body", () => {
    const draft = draftOf(fixture);
    draft.name = "edited";
    draft.classId = "";
    draft.rows.push({ option: "008", choice: "9" }, { option: "", choice: "" });
    const body = must(savePlanBody(draft));
    expect(body).toEqual({
      name: "edited",
      race_id: 1,
      body_type: 0,
      class_id: null,
      choices: { "1": 2, "3": 4, "8": 9 },
      replace: false,
    });
    expect(readPlan({ kind: "looks_save", body })).toEqual({ kind: "looks_save", body });
    expect(saveWords(body)).toEqual([
      "uv", "run", "wowlab", "looks", "save", "--race=1", "--sex=0",
      "--choice=1=2", "--choice=3=4", "--choice=8=9", "--", "edited",
    ]);
  });

  it("refuses what wowlab would refuse", () => {
    const bad = (part: object) => savePlanBody({ ...draftOf(fixture), ...part });
    expect(bad({ name: "a b" })).toBeNull();
    expect(bad({ bodyType: "2" })).toBeNull();
    expect(bad({ raceId: "Human" })).toBeNull();
    expect(bad({ rows: [{ option: "1", choice: "" }] })).toBeNull();
    expect(bad({ rows: [{ option: "1", choice: "2" }, { option: "01", choice: "3" }] })).toBeNull();
    expect(draftProblems({ ...draftOf(fixture), rows: [{ option: "1234567890", choice: "1" }] })).toHaveLength(1);
  });

  it("ships no image", () => {
    for (const folder of ["src/components/looks", "src/app/c/[id]/looks"]) {
      const names = readdirSync(path.join(process.cwd(), folder), { recursive: true }).map(String);
      expect(names.filter((n) => /\.(png|jpe?g|webp|gif|svg|avif|blp|glb)$/i.test(n))).toEqual([]);
    }
  });
});
