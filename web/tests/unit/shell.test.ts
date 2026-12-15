import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { classByToken, classIconUrl, iconUrl, raceByToken, raceIconUrl } from "@/lib/gamenames";
import { sectionOf, sections, SIGNED_OUT, switchCharacter, type ShellState } from "@/lib/nav";
import { isLivePlanKind } from "@/lib/plans";

const APP = new URL("../../src/app/", import.meta.url);
const player: ShellState = { signedIn: true, characters: [{ id: "abc", label: "One Two" }] };

function pageFile(href: string): string {
  const route = href.replace(/^\/c\/[^/]+/, "/c/[id]").replace(/^\//, "");
  return fileURLToPath(new URL(`${route}/page.tsx`, APP));
}

describe("the header's sections", () => {
  it("are the app's six, in its order", () => {
    expect(sections("/", SIGNED_OUT).map((s) => s.label)).toEqual([
      "Characters", "Keybinds", "Addons", "Backups", "Live", "Advanced",
    ]);
  });

  it("every link has a page", () => {
    for (const s of sections("/", player)) {
      for (const href of [s.href, ...s.tabs.map((t) => t.href)]) expect(existsSync(pageFile(href)), href).toBe(true);
    }
  });

  it("leaves out one character's pages when there is none to show", () => {
    const hrefs = sections("/", SIGNED_OUT).flatMap((s) => [s.href, ...s.tabs.map((t) => t.href)]);
    expect(hrefs.filter((h) => h.startsWith("/c/"))).toEqual([]);
  });

  it("knows the section and keeps the page on a character switch", () => {
    expect(sectionOf("/c/a/keybinds/sheet")).toBe("keybinds");
    expect(sectionOf("/c/a/state")).toBe("backups");
    expect(sectionOf("/c/a/looks")).toBe("characters");
    expect(sectionOf("/sync")).toBe("advanced");
    expect(sectionOf("/")).toBeNull();
    expect(switchCharacter("/c/a/practice", "b")).toBe("/c/b/practice");
    expect(switchCharacter("/addons", "b")).toBe("/c/b");
  });
});

describe("names and icons", () => {
  it("finds a class and a race by the client's tokens", () => {
    expect(classByToken("WARLOCK")?.specs.map((s) => s.name)).toEqual(["Affliction", "Demonology", "Destruction"]);
    expect(raceByToken("Scourge")?.name).toBe("Undead");
    expect(raceByToken(5)?.name).toBe("Undead");
    expect(raceByToken("Night Elf")?.id).toBe(4);
  });

  it("builds render-host addresses, and none from text that is not a name", () => {
    expect(classIconUrl("WARLOCK")).toBe("https://render.worldofwarcraft.com/us/icons/56/classicon_warlock.jpg");
    expect(raceIconUrl("Scourge", 1, "eu")).toBe(
      "https://render.worldofwarcraft.com/eu/icons/56/achievement_character_undead_female.jpg",
    );
    expect(iconUrl("../x")).toBeNull();
    expect(iconUrl("x", "evil.example/")).toBeNull();
    expect(classIconUrl("NOPE")).toBeNull();
  });
});

describe("plan kinds", () => {
  it("has the three the database takes, the data-folder kinds M27-10 added, the install kinds M27-18 added and the crew kinds M27-27 added; another is not live", () => {
    for (const kind of ["proposal", "addons", "profile"]) expect(isLivePlanKind(kind)).toBe(true);
    expect(isLivePlanKind("note")).toBe(true);
    expect(isLivePlanKind("sv_merge")).toBe(true);
    for (const kind of ["crew_rate", "crew_note", "crew_forget", "crew_send", "crew_sync"]) {
      expect(isLivePlanKind(kind)).toBe(true);
    }
    // No database kind: never live.
    expect(isLivePlanKind("crew_export")).toBe(false);
    expect(isLivePlanKind("bag_sort")).toBe(false);
  });
});
