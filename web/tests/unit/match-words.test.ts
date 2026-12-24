import { describe, expect, it } from "vitest";

import { formatDate, formatFigure, formatLevels, formatLocalDate, plural } from "@/lib/format";

describe("the match pages' figures and words", () => {
  it("rounds damage and healing to whole numbers, the rest to one decimal", () => {
    expect(formatFigure("damage", 27073.8)).toBe("27,074");
    expect(formatFigure("healing", 0.4)).toBe("0");
    expect(formatFigure("killing_blows", 3.3333)).toBe("3.3");
    expect(formatFigure("deaths", 2)).toBe("2");
  });

  it("says one death and several deaths", () => {
    expect(plural(1, "death")).toBe("1 death");
    expect(plural(0, "death")).toBe("0 deaths");
    expect(plural(2, "killing blow")).toBe("2 killing blows");
    expect(plural(1200, "battleground")).toBe("1,200 battlegrounds");
  });

  it("labels levels, and leaves what it cannot read", () => {
    expect(formatLevels("20-29")).toBe("Levels 20-29");
    expect(formatLevels("39")).toBe("Level 39");
    expect(formatLevels("unknown")).toBe("unknown");
  });

  it("gives the local time without naming a zone, and an unreadable date as sent", () => {
    const iso = "2026-12-13T21:04:00Z";
    expect(formatDate(iso)).toBe("13 Dec 2026, 21:04 UTC");
    expect(formatLocalDate(iso)).toMatch(/^1[34] Dec 2026, \d\d:\d\d$/);
    expect(formatLocalDate("soon")).toBe("soon");
  });
});
