import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import hostileGear from "../../fixtures/character/hostile/char-gear.json";
import gearRow from "../../fixtures/character/level-30/char-gear.json";
import { TodaySlot } from "@/components/character/slots/Today";
import { oneLine, SaveNote } from "@/components/character/slots/TodayActions";
import { isLivePlanKind } from "@/lib/plans";
import {
  isKeptBody,
  keptRows,
  linkForgetWords,
  linkSetBody,
  linkSetWords,
  noteClearWords,
  notePlanBody,
  noteSetWords,
  noteView,
} from "@/lib/today";

const T = { character: "1/Sandgraal-Rizzen", flavor: "_forever_" };

// Constructed (labelled): no fixture saves a link, and `char kept`'s fixture
// arrives with M27-03.
const LINK = {
  site: "forevertwinking",
  site_name: "ForeverTwinking",
  kind: "profile",
  label: "My page",
  url: "https://example.invalid/sandgraal",
  saved_at: "2026-12-14T06:00:00Z",
};
const KEPT = {
  kept: [
    {
      game_name: "Constructedkept Rizzen",
      level: 13,
      class_file: "WARLOCK",
      class_name: null,
      mtime_ns: 1797301958487837207,
      created_at: "2026-12-15T02:46:14.613660Z",
      snapshots_holding: 1,
      folder_present: false,
      error: null,
    },
  ],
};

describe("noteView", () => {
  it("reads the note and the character from char gear", () => {
    const v = noteView(gearRow.body);
    expect(v.target).toEqual(T);
    expect(v.text).toMatch(/^Level 30 now/);
    expect(v.savedAt).toBe("2026-12-14T06:10:52Z");
    expect(v.links).toEqual([]);
  });

  it("shows unsafe characters as codes and does not prefill them", () => {
    const v = noteView(hostileGear.body);
    expect(v.text).toContain("⟨U+202E⟩");
    expect(v.draft).toBe("");
  });

  it("links only an https address", () => {
    const v = noteView({ ...gearRow.body, saved_links: [LINK, { ...LINK, url: "javascript:alert(1)" }] });
    expect(v.links.map((l) => l.url)).toEqual(["https://example.invalid/sandgraal", null]);
  });

  it("survives a body with nothing in it", () => {
    expect(noteView({})).toMatchObject({ target: null, text: null, links: [] });
  });
});

describe("commands and plan bodies", () => {
  it("keeps free text after -- and report values after =", () => {
    expect(noteSetWords(T, "--yes").slice(-2)).toEqual(["--", "--yes"]);
    expect(linkSetWords(T, "abc").slice(-2)).toEqual(["--", "abc"]);
    expect(noteClearWords(T)).toEqual([
      "uv", "run", "wowlab", "char", "note", "clear", "--character=1/Sandgraal-Rizzen", "--flavor=_forever_",
    ]);
    expect(linkForgetWords(T, "forevertwinking", "profile").slice(-2)).toEqual([
      "--site=forevertwinking",
      "--kind=profile",
    ]);
  });

  it("carries no empty or oversize note, and no unsafe or non-https address", () => {
    expect(notePlanBody(T, "  ")).toBeNull();
    expect(notePlanBody(T, "x".repeat(2001))).toBeNull();
    expect(notePlanBody(T, null)).toEqual({ character: T.character, text: null });
    expect(linkSetBody(T, "javascript:alert(1)")).toBeNull();
    expect(linkSetBody(T, "http://example.invalid/")).toBeNull();
    expect(linkSetBody(T, "https://example.invalid/a")).not.toBeNull();
  });

  it("is not live until M27-10 adds the kinds, so only the command shows", () => {
    expect(isLivePlanKind("note")).toBe(false);
    expect(isLivePlanKind("link")).toBe(false);
  });
});

describe("a multi-line note", () => {
  it("says it cannot be copied and offers one line", () => {
    const html = renderToStaticMarkup(<SaveNote target={T} draft={"Boots\nthen wrists"} setup={{ kind: "off" }} />);
    expect(html).toContain("This note has line breaks");
    expect(html).toContain("Join into one line");
    expect(html).toContain('data-refused="true"');
    expect(oneLine("Boots\n\n then wrists ")).toBe("Boots then wrists");
  });
});

describe("keptRows", () => {
  it("reads a kept character", () => {
    expect(isKeptBody(KEPT)).toBe(true);
    expect(isKeptBody({ kept: "no" })).toBe(false);
    expect(keptRows(KEPT)[0]).toMatchObject({
      name: "Constructedkept Rizzen",
      level: 13,
      className: "Warlock",
      backedUpAt: "2026-12-15T02:46:14.613660Z",
      folderPresent: false,
    });
  });
});

describe("TodaySlot in demo mode", () => {
  it("shows the note, the fallback commands and no Apply button", async () => {
    const html = renderToStaticMarkup(await TodaySlot({ characterId: "sandgraal-rizzen" }));
    expect(html).toContain("Level 30 now");
    expect(html).toContain("char note clear");
    expect(html).toContain("char note set");
    expect(html).not.toContain("apply-on-pc");
    expect(html).toContain("Kept only in a backup");
  });
});
