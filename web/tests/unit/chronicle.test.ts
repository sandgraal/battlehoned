import { describe, expect, it } from "vitest";

import gearRow from "../../fixtures/character/level-30/char-gear.json";
import historyRow from "../../fixtures/character/level-30/char-history.json";
import { timelineView } from "@/lib/character";
import { battleDays, highlights, moments, thenViews } from "@/lib/chronicle";
import { demoSummaries } from "@/lib/data";
import type { CharGearReport, CharHistoryReport } from "@/lib/reports";
import { withOptions } from "@/lib/simoptions";
import { decodeStory, encodeStory, type Story } from "@/lib/story";

const history = historyRow.body as unknown as CharHistoryReport;
const gear = gearRow.body as unknown as CharGearReport;

describe("chronicle", () => {
  it("reads each save's gear and professions back from the changes", () => {
    const [now, first] = thenViews(history, gear);
    expect(now?.level).toBe(30);
    expect(first?.level).toBe(13);
    const slot = (v: typeof now, n: number) => v?.slots.find((s) => s.slot === n);
    expect(slot(first, 1)?.name).toBeNull();
    expect(slot(first, 1)?.changedSince).toBe(true);
    expect(slot(now, 1)?.name).toBe("Durable Hat of Shadow Wrath");
    expect(slot(first, 17)?.name).toBe("Native Branch of the Owl");
    expect(first?.professions).toContainEqual({ name: "Cooking", rank: "17 of 75" });
  });

  // Constructed (boundary): head A to B, a save not compared, then C to D.
  it("never carries an item across a save that was not compared", () => {
    const item = (name: string) => ({ name, item_level: 1 });
    const change = (before: string, after: string) => [{ slot: 1, before: item(before), after: item(after) }];
    const row = (n: number, gear_changes: unknown[], gear_not_compared: string | null = null) => ({
      saved_at_ns: n * 1e15,
      gear_changes,
      gear_not_compared,
      profession_changes: [],
    });
    const views = thenViews(
      {
        rows: [
          row(1, [], "the first record"),
          row(2, change("A", "B")),
          row(3, [], "constructed gap"),
          row(4, []),
          row(5, change("C", "D")),
        ],
      } as unknown as CharHistoryReport,
      null,
    ).reverse();
    expect(views.map((v) => v.slots[0]?.name)).toEqual(["A", "B", "C", "C", "D"]);

    const open = thenViews(
      {
        rows: [row(1, [], "the first record"), row(2, change("A", "B")), row(3, [], "constructed gap")],
      } as unknown as CharHistoryReport,
      null,
    );
    expect(open[0]?.slots[0]).toMatchObject({ known: false, name: null });
  });

  it("names the levels passed and the gear changed", () => {
    const latest = timelineView(history).entries[0];
    expect(latest && highlights(latest)).toEqual(["+17 levels", "Passed level 30", "18 gear changes"]);
  });

  it("puts battle days among the saves, finished matches only, naming nobody", () => {
    const matches = demoSummaries();
    const days = battleDays(matches);
    const finished = matches.filter((m) => m.status === "final").length;
    expect(days.reduce((n, d) => n + d.matches, 0)).toBe(finished);
    const all = moments(timelineView(history), days, "all");
    expect(all.length).toBe(2 + days.length);
    expect([...all].sort((a, b) => b.at.localeCompare(a.at))).toEqual(all);
    expect(moments(timelineView(history), days, "battles").every((m) => m.kind === "battle")).toBe(true);
    for (const o of matches.flatMap((m) => m.opponents)) expect(JSON.stringify(days)).not.toContain(o.name);
  });
});

const story: Story = {
  name: null,
  cls: "WARLOCK",
  level: 30,
  itemLevel: 28,
  saves: 2,
  from: "2026-11-13T03:00:00.000Z",
  to: "2026-12-01T02:00:00.000Z",
  moments: [{ at: "2026-12-01T02:00:00.000Z", text: "+17 levels" }],
  gear: [{ slot: "Head", name: "Hat of Ünicode", itemLevel: 32 }],
  professions: ["Cooking 171"],
  battles: null,
};

describe("a shared story", () => {
  it("survives the link", () => {
    expect(decodeStory(`#${encodeStory(story)}`)).toEqual(story);
  });

  // Constructed hostile input: a link anyone could type.
  it("refuses junk, breaks addresses, shows control characters and caps lists", () => {
    for (const bad of ["", "#", "#!!", "#e30", `#${"a".repeat(20000)}`]) expect(decodeStory(bad)).toBeNull();
    const read = decodeStory(
      encodeStory({
        ...story,
        name: "a\u202eb https://x.example evil.com/login",
        moments: Array.from({ length: 50 }, () => ({ at: "2026-12-01T02:00:00Z", text: "x" })),
      }),
    );
    expect(read?.name).not.toContain("\u202e");
    expect(read?.name).not.toMatch(/:\/\/|\w\.[a-z]{2}/i);
    const odd = decodeStory(encodeStory({ ...story, level: 30.5, itemLevel: 1e6, name: "10.0.0.1/x", saves: 2 }));
    expect([odd?.level, odd?.itemLevel, odd?.name]).toEqual([null, null, "10 0 0.1/x"]);
    expect(read?.moments).toHaveLength(12);
  });
});

describe("simulator options", () => {
  const none = { fight: "", seconds: "", targets: "", weights: false, html: false };

  it("leaves the profile alone with nothing set", () => {
    expect(withOptions("p=1", none)).toBe("p=1");
  });

  it("writes only bounded values", () => {
    expect(withOptions("p=1", { ...none, fight: "Patchwerk", seconds: "300", targets: "99", weights: true })).toBe(
      "p=1\n\nfight_style=Patchwerk\nmax_time=300\ncalculate_scale_factors=1",
    );
    expect(withOptions("p=1", { ...none, fight: "x\ny", seconds: "1e9" })).toBe("p=1");
  });
});
