import { describe, expect, it } from "vitest";

import hostileGear from "../../fixtures/character/hostile/char-gear.json";
import hostileSimc from "../../fixtures/character/hostile/char-simc.json";
import hostileTalents from "../../fixtures/character/hostile/talents-char.json";
import { banner, paperdoll, simcView, siteButtons, talentsView, todayView } from "@/lib/character";
import { readReport } from "@/lib/reports";
import { copySafe, unsafeCodes, visible, visibleLines } from "@/lib/safetext";

// Constructed hostile input (L8 allows it for this): a right-to-left
// override, a bell, a carriage return and a line feed.
const HOSTILE = "a\u202eb\u0007\r\nc d";

describe("visible", () => {
  it("shows every control, format and separator character as a code", () => {
    expect(visible(HOSTILE)).toBe("a⟨U+202E⟩b⟨U+0007⟩⟨U+000D⟩⟨U+000A⟩c d");
    expect(visible("line\u2028sep\u2029para\u200bzw\ufeffbom")).toBe(
      "line⟨U+2028⟩sep⟨U+2029⟩para⟨U+200B⟩zw⟨U+FEFF⟩bom",
    );
    expect(visible("Plain text, ü and 漢字.")).toBe("Plain text, ü and 漢字.");
    expect(visible(42)).toBe("");
  });

  it("keeps line feeds for a multi-line text, and codes the rest", () => {
    expect(visibleLines(HOSTILE)).toBe("a⟨U+202E⟩b⟨U+0007⟩⟨U+000D⟩\nc d");
  });
});

describe("copySafe", () => {
  it("refuses any unsafe character", () => {
    expect(copySafe(HOSTILE)).toBe(false);
    expect(copySafe(HOSTILE, { allowNewlines: true })).toBe(false);
    expect(unsafeCodes(HOSTILE)).toEqual(["U+202E", "U+0007", "U+000D", "U+000A"]);
    expect(unsafeCodes(HOSTILE, { allowNewlines: true })).toEqual(["U+202E", "U+0007", "U+000D"]);
  });

  it("allows a line feed only when asked, and nothing else", () => {
    expect(copySafe("one\ntwo")).toBe(false);
    expect(copySafe("one\ntwo", { allowNewlines: true })).toBe(true);
    expect(copySafe("one\r\ntwo", { allowNewlines: true })).toBe(false);
    expect(copySafe("tab\there", { allowNewlines: true })).toBe(false);
    expect(copySafe("CIdBa0K/6fjlwoPQnhZ43Pxt")).toBe(true);
  });
});

describe("the mappers show report text through visible", () => {
  const gear = readReport("char gear", hostileGear.body);
  const simc = readReport("char simc", hostileSimc.body);
  const talents = readReport("talents char", hostileTalents.body);
  if (!gear || !simc || !talents) throw new Error("the constructed fixtures must have their kinds' shapes");

  it("item names, the note and link labels", () => {
    const head = paperdoll(gear).left.find((s) => s.slot === 1);
    expect(head?.name).toBe("Hat a⟨U+202E⟩b⟨U+0007⟩⟨U+000D⟩⟨U+000A⟩c d");
    expect(todayView(gear).note).toBe("Note a⟨U+202E⟩b⟨U+0007⟩⟨U+000D⟩⟨U+000A⟩c d");
    const armory = siteButtons(gear).find((b) => b.group === "profiles");
    expect(armory?.label).toBe("Armory a⟨U+202E⟩b⟨U+0007⟩⟨U+000D⟩⟨U+000A⟩c d");
    expect(armory?.siteName).not.toMatch(/[\u202e\u0007\r\n]/);
    expect(banner(gear).name).not.toMatch(/\p{Cc}|\p{Cf}/u);
  });

  it("the SimulationCraft text and the loadout, kept raw for the refusal", () => {
    const view = simcView(simc);
    expect(view.shownText).toContain("# a⟨U+202E⟩b⟨U+0007⟩⟨U+000D⟩\nc d");
    expect(copySafe(view.text, { allowNewlines: true })).toBe(false);
    const t = talentsView(talents, gear);
    expect(t.loadoutShown).toBe("CIdBa0K⟨U+202E⟩/6fj");
    expect(copySafe(t.loadout ?? "")).toBe(false);
  });
});
