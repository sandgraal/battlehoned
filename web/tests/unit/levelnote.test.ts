import { describe, expect, it } from "vitest";

import { levelNote } from "@/lib/readiness";

describe("why a character is set against its list (M30-15)", () => {
  it("says nothing at a list's own level, or when a level is unknown", () => {
    expect(levelNote(29, 29)).toBeNull();
    expect(levelNote(null, 29)).toBeNull();
    expect(levelNote(24, null)).toBeNull();
  });

  it("names the next list up for a level between two", () => {
    const note = levelNote(24, 29) ?? "";
    expect(note).toContain("Level 24 is compared with the level 29 list");
    expect(note).toContain("19, 29, 39, 49 and 59");
  });

  it("says a level 60 is past the last list", () => {
    expect(levelNote(60, 59)).toBe("Level 60 is above the level 59 list it is compared with; no list goes past level 59.");
  });
});
