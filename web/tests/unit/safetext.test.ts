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

  it("codes an escape, a C1 control and a NUL, as the Addons page did", () => {
    expect(visible("a\u001bb\u202ec\u0085")).toBe("a⟨U+001B⟩b⟨U+202E⟩c⟨U+0085⟩");
    expect(visible("a\u0000b")).toBe("a⟨U+0000⟩b");
    expect(visible("A\u001b[201~\u0015touch /tmp/pwned\n")).toBe("A⟨U+001B⟩[201~⟨U+0015⟩touch /tmp/pwned⟨U+000A⟩");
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

  it("refuses what the Addons page refused, line feeds allowed or not", () => {
    // A bracketed-paste end and a line kill, a C1 next-line, a bidi override,
    // a zero-width space, both Unicode separators, a NUL.
    for (const evil of ["A\u001b[201~\u0015touch /tmp/pwned", "x\u0085y", "a\u202eb", "a\u200bb", "a\u2028b", "a\u2029b", "a\u0000b"]) {
      expect(copySafe(evil), JSON.stringify(evil)).toBe(false);
      expect(copySafe(evil, { allowNewlines: true }), JSON.stringify(evil)).toBe(false);
    }
    expect(unsafeCodes("x\u0085y\u0000")).toEqual(["U+0085", "U+0000"]);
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

describe("copySafe and lone surrogates (M27-19)", () => {
  it("refuses an unpaired surrogate, takes a pair", async () => {
    const { copySafe } = await import("@/lib/safetext");
    expect(copySafe("a\ud800b")).toBe(false);
    expect(copySafe("a\udc00")).toBe(false);
    expect(copySafe("a😀b")).toBe(true);
  });
});
