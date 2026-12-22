import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { classByToken, classIconUrl, iconUrl, raceByToken, raceIconUrl } from "@/lib/gamenames";
import { heldLayer } from "@/lib/keybinds";
import { sectionOf, sections, SIGNED_OUT, switchCharacter, type ShellState } from "@/lib/nav";
import { isLivePlanKind } from "@/lib/plans";
import { needsAddon } from "@/lib/syncwords";

const APP = new URL("../../src/app/", import.meta.url);
const player: ShellState = { signedIn: true, characters: [{ id: "abc", label: "One Two" }] };

function pageFile(href: string): string {
  const route = href.replace(/^\/c\/[^/]+/, "/c/[id]").replace(/^\//, "");
  return fileURLToPath(new URL(`${route}/page.tsx`, APP));
}

describe("the header's sections", () => {
  it("are these five, in order: gear, keys, backups, matches, then More", () => {
    expect(sections("/", SIGNED_OUT).map((s) => s.label)).toEqual([
      "Characters & gear", "Keybinds & macros", "Backups", "Matches", "More",
    ]);
  });

  it("every link has a page", () => {
    for (const s of sections("/", player)) {
      for (const href of [s.href, ...s.tabs.map((t) => t.href)]) expect(existsSync(pageFile(href)), href).toBe(true);
    }
  });

  it("leads with a character's keybinds, keeps the other pages under More and links Economy nowhere", () => {
    const all = sections("/", player);
    expect(all.find((x) => x.key === "keybinds")?.href).toBe("/c/abc/keybinds");
    const more = all.find((x) => x.key === "more")?.tabs.map((t) => t.href) ?? [];
    for (const href of ["/crew", "/live", "/c/abc/looks", "/c/abc/practice", "/addons", "/sync", "/privacy"]) {
      expect(more).toContain(href);
    }
    expect(all.flatMap((x) => [x.href, ...x.tabs.map((t) => t.href)])).not.toContain("/economy");
  });

  it("leaves out one character's pages when there is none to show", () => {
    const hrefs = sections("/", SIGNED_OUT).flatMap((s) => [s.href, ...s.tabs.map((t) => t.href)]);
    expect(hrefs.filter((h) => h.startsWith("/c/"))).toEqual([]);
  });

  it("sends keys and matches to their say-what-it-needs pages when signed out with no character", () => {
    const all = sections("/", SIGNED_OUT);
    expect(all.find((x) => x.key === "keybinds")?.href).toBe("/keybinds");
    expect(all.find((x) => x.key === "matches")?.href).toBe("/matches");
  });

  it("knows the section and keeps the page on a character switch", () => {
    expect(sectionOf("/c/a/keybinds/sheet")).toBe("keybinds");
    expect(sectionOf("/c/a/state")).toBe("backups");
    expect(sectionOf("/c/a/matches/last")).toBe("matches");
    expect(sectionOf("/c/a")).toBe("characters");
    expect(sectionOf("/c/a/looks")).toBe("more");
    expect(sectionOf("/crew/spy")).toBe("more");
    expect(sectionOf("/sync")).toBe("more");
    expect(sectionOf("/keybinds")).toBe("keybinds");
    expect(sectionOf("/matches")).toBe("matches");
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

describe("the modifier a player holds", () => {
  const keys = (on: Partial<Record<"shiftKey" | "ctrlKey" | "altKey" | "metaKey", boolean>>) =>
    heldLayer({ shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...on });

  it("is a layer for Shift, Ctrl or Alt alone", () => {
    expect(keys({ shiftKey: true })).toBe("shift");
    expect(keys({ ctrlKey: true })).toBe("ctrl");
    expect(keys({ altKey: true })).toBe("alt");
  });

  it("is none for no modifier, two of them (also AltGr) or Meta", () => {
    expect(keys({})).toBeNull();
    expect(keys({ ctrlKey: true, altKey: true })).toBeNull();
    expect(keys({ ctrlKey: true, shiftKey: true })).toBeNull();
    expect(keys({ metaKey: true, shiftKey: true })).toBeNull();
  });
});

describe("what needs the lab-addon", () => {
  it("is told from the command", () => {
    expect(needsAddon("char gear")).toBe(true);
    expect(needsAddon(["battlehoned", "talents", "char", "--fetch"])).toBe(true);
    expect(needsAddon(["battlehoned", "char", "binds"])).toBe(false);
    expect(needsAddon("macros list")).toBe(false);
  });
});
