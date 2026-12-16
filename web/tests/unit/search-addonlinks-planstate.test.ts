import { describe, expect, it } from "vitest";

import { sourceLinks } from "@/lib/addonlinks";
import { planState, readPlanRows, restoresSnapshot, updatesFolder } from "@/lib/planstate";
import { searchEntries, type SearchEntry } from "@/lib/searchmatch";

describe("where an addon comes from", () => {
  it("puts GitHub first, then CurseForge and Wago by their ids", () => {
    const links = sourceLinks(
      "A",
      [["X-Wago-ID", "Rn6VLLGd"], ["X-Curse-Project-ID", "61621"], ["X-Website", "https://example.org/a"]],
      "https://github.com/o/a",
    );
    expect(links.map((l) => l.site)).toEqual(["github", "curseforge", "wago", "website"]);
  });

  it("takes no address that is not plain https, and offers searches when none is left", () => {
    const links = sourceLinks(
      "A&B",
      [["X-Website", "javascript:alert(1)"], ["X-Website", "https://u:p@example.org/"], ["X-Curse-Project-ID", "1/../x"]],
      null,
    );
    expect(links.map((l) => l.site)).toEqual(["search", "search"]);
    expect(links[0]?.url).toContain("search=A%26B");
  });

  it("does not take a look-alike host for GitHub", () => {
    expect(sourceLinks("A", [["X-Website", "https://notgithub.com/o/a"]], null)[0]?.site).toBe("website");
  });
});

describe("a queued plan's state", () => {
  const row = (over: Record<string, unknown>) => ({
    kind: "snap_restore",
    body: { snapshot: "s1" },
    status: "pending",
    created_at: "2026-12-16T10:00:00Z",
    expires_at: "2026-12-17T10:00:00Z",
    decided_at: null,
    ...over,
  });
  const now = Date.parse("2026-12-16T11:00:00Z");

  it("reads newest first and leaves out what is not a plan row", () => {
    const got = readPlanRows([row({}), row({ created_at: "2026-12-16T10:30:00Z" }), null, row({ body: 1 })]);
    expect(got.map((p) => p.createdAt)).toEqual(["2026-12-16T10:30:00Z", "2026-12-16T10:00:00Z"]);
  });

  it("is waiting, applied, not applied or expired", () => {
    const state = (over: Record<string, unknown>) => {
      const plan = readPlanRows([row(over)])[0];
      return plan ? planState(plan, now).state : null;
    };
    expect(state({})).toBe("waiting");
    expect(state({ expires_at: "2026-12-16T10:30:00Z" })).toBe("expired");
    expect(state({ status: "applied" })).toBe("applied");
    expect(state({ status: "refused" })).toBe("not-applied");
    expect(state({ status: "declined" })).toBe("not-applied");
  });

  it("shows a plan one computer claimed as being applied there, until it expires (M28-04)", () => {
    const [claimed] = readPlanRows([row({ status: "claimed" })]);
    expect(claimed && planState(claimed, now)).toEqual({
      state: "waiting",
      words: "Being applied on your computer",
      at: "2026-12-16T10:00:00Z",
    });
    const [stale] = readPlanRows([row({ status: "claimed", expires_at: "2026-12-16T10:30:00Z" })]);
    expect(stale && planState(stale, now).state).toBe("expired");
  });

  it("is matched to its snapshot or its addon folder", () => {
    const [restore] = readPlanRows([row({})]);
    const [update] = readPlanRows([row({ kind: "addons_update", body: { addons: ["Questie"], all: false } })]);
    expect(restore && restoresSnapshot(restore, "s1")).toBe(true);
    expect(update && updatesFolder(update, ["Questie"])).toBe(true);
    expect(update && updatesFolder(update, ["Other"])).toBe(false);
  });
});

describe("the search", () => {
  const entries: SearchEntry[] = [
    { group: "Addons", title: "DBM Questie helper", sub: "1.0", href: "/a" },
    { group: "Addons", title: "Questie", sub: "12", href: "/b" },
    { group: "Characters", title: "30 · Sandgraal", sub: "Warlock", href: "/c" },
  ];

  it("wants every word, ranks a title's start first and groups in a fixed order", () => {
    expect(searchEntries(entries, "questie")[0]?.hits.map((h) => h.href)).toEqual(["/b", "/a"]);
    expect(searchEntries(entries, "sandgraal warlock").map((g) => g.group)).toEqual(["Characters"]);
    expect(searchEntries(entries, "  ")).toEqual([]);
    expect(searchEntries(entries, "questie warlock")).toEqual([]);
  });
});
