import { existsSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MatchScene } from "@/components/Scenery";
import { classBackdrop, fieldOf, fieldPicture, resultPicture } from "@/lib/scenery";

const there = (src: string) => existsSync(new URL(`../../public${src}`, import.meta.url));

describe("the pictures chosen", () => {
  it("has a backdrop for each of the nine classes and none for others", () => {
    for (const token of ["WARRIOR", "PALADIN", "HUNTER", "ROGUE", "PRIEST", "SHAMAN", "MAGE", "WARLOCK", "DRUID"]) {
      expect(there(classBackdrop(token) ?? "/missing"), token).toBe(true);
    }
    for (const token of [null, "", "MONK", "../x"]) expect(classBackdrop(token)).toBeNull();
  });

  it("goes by the battleground's recorded name, and does not guess", () => {
    expect(["Warsong Gulch", "Arathi Basin", "Battle for Gilneas", "Alterac Valley"].map(fieldOf)).toEqual([
      "flag",
      "resources",
      "resources",
      "valley",
    ]);
    for (const name of ["Darkspear Islands", "Warsong Gulch (Winter)", "Vallée d'Alterac", "__proto__"]) {
      expect(fieldOf(name)).toBe("unknown");
    }
    for (const map of ["Warsong Gulch", "Arathi Basin", "Alterac Valley", "x"]) {
      expect(there(fieldPicture(map).src)).toBe(true);
      expect(there(fieldPicture(map, true).src)).toBe(true);
    }
  });

  it("has a result picture for a known result only", () => {
    for (const result of ["win", "loss", "draw"] as const) expect(there(resultPicture(result)?.src ?? "/missing")).toBe(true);
    expect(resultPicture("unknown")).toBeNull();
  });

  it("describes the large pictures, and hides the card thumbnail's from a screen reader", () => {
    const large = renderToStaticMarkup(<MatchScene map="Warsong Gulch" result="win" />);
    expect(large).toContain("Victory:");
    expect(large).not.toContain('alt=""');
    expect(large).not.toContain("lazy");
    const small = renderToStaticMarkup(<MatchScene map="Warsong Gulch" result="unknown" small />);
    expect(small).toContain('alt=""');
    expect(small).toContain('loading="lazy"');
    expect(small).not.toContain("result-");
  });
});
