/**
 * Schema refusals, on constructed inputs. These are rules about our own
 * template format, not wire-format claims, so the spell ids and trait nodes
 * here are only numbers; the real templates are graded against DB2 fixtures
 * in `template-content.test.ts`. Every refusal has a control that parses.
 */
import { describe, expect, it } from "vitest";
import { type ZodType } from "zod";

import {
  FLOOR_REACH,
  isWowlazymacrosUrl,
  LABEL_GRANTED,
  LABEL_TALENT,
  LEVEL_CAP,
  MACRO_TEXT_LIMIT,
  macroArguments,
  macroCommands,
  macroPressedIds,
  macroSpellIds,
  nameableArguments,
  nonCommandLines,
  parseSourceRef,
  parseTemplate,
  RotationTemplateSchema,
  type RotationTemplateInput,
  ShippableTemplateSchema,
  type SpellRow,
  STUB_NAME_ALLOWANCE,
  stubMacroLength,
  templateSchemaWithSpellData,
  type TraitNodeEvidence,
  unlockLabel,
} from "../src/index";

const APL = "engine/class_modules/apl/apl_example.cpp@f8352efc";

function base(overrides: Partial<RotationTemplateInput> = {}): RotationTemplateInput {
  return {
    specId: 70,
    gameVersion: "12.1.0",
    author: "test",
    sources: [`simc-apl: ${APL}`],
    priority: [
      { spellId: 1001, role: "spender", provenance: "simc-apl", source: `${APL}#L10` },
      { spellId: 1002, role: "builder", provenance: "simc-apl", source: `${APL}#L11` },
    ],
    ...overrides,
  };
}

/** A template the shippable schema accepts: a floor and an unlock on every line. */
function shippable(overrides: Partial<RotationTemplateInput> = {}): RotationTemplateInput {
  return base({
    minTemplateLevel: 10,
    priority: [
      {
        spellId: 1001,
        role: "spender",
        unlock: { kind: "level", level: 10 },
        provenance: "simc-apl",
        source: `${APL}#L10`,
      },
      {
        spellId: 1002,
        role: "builder",
        unlock: { kind: "talent", traitNodeId: 5001 },
        provenance: "simc-apl",
        source: `${APL}#L11`,
      },
    ],
    ...overrides,
  });
}

const accepts = (input: unknown, schema: ZodType = RotationTemplateSchema): boolean =>
  schema.safeParse(input).success;

function issuesOf(input: unknown, schema: ZodType = RotationTemplateSchema): string {
  const result = schema.safeParse(input);
  expect(result.success).toBe(false);
  return JSON.stringify(result.error?.issues);
}

const everyClick = (line: string, extra: Partial<RotationTemplateInput> = {}) =>
  base({ everyClick: [{ line, provenance: "author" }], ...extra });

describe("template schema: defaults", () => {
  it("applies the documented defaults", () => {
    const minimal = RotationTemplateSchema.parse({
      specId: 63,
      gameVersion: "12.1.0",
      author: "test",
      sources: [],
      priority: [{ spellId: 133, role: "filler", provenance: "verify" }],
    });
    expect(minimal.clickRate).toBe(250);
    expect(minimal.status).toBe("draft");
    expect(minimal.opener).toBeNull();
    expect(minimal.everyClick).toEqual([]);
    expect(minimal.stub).toEqual([]);
    expect(minimal.activationNotes).toEqual([]);
    expect(minimal.minTemplateLevel).toBeUndefined();
    expect(minimal.priority[0]?.tags).toEqual([]);
  });

  it("accepts the base fixture used by the refusals below", () => {
    expect(accepts(base())).toBe(true);
  });
});

describe("template schema: reading macro text", () => {
  it("reads every command line of a multi-line macro", () => {
    expect(macroCommands("/startattack\n  /cast [combat] 1003\n#showtooltip")).toEqual([
      { command: "startattack", rest: "" },
      { command: "cast", rest: " [combat] 1003" },
    ]);
    expect(macroArguments("/startattack\n/cast Divine Steed")).toEqual([
      { command: "cast", argument: "Divine Steed" },
    ]);
  });

  it("still reads a command on a line that carries U+2028 or U+2029", () => {
    expect(macroCommands("/cast 1003\u2028")).toHaveLength(1);
    expect(macroArguments("/cast Avenging Wrath\u2029")).toEqual([
      { command: "cast", argument: "Avenging Wrath" },
    ]);
  });

  it("splits clauses and conditionals when reading macro arguments", () => {
    expect(macroArguments("/cast [mod:alt,combat] !31884; [nomod] 85256")).toEqual([
      { command: "cast", argument: "!31884" },
      { command: "cast", argument: "85256" },
    ]);
    expect(macroArguments("/castrandom 1, 2")).toHaveLength(2);
    expect(macroArguments("/startattack")).toEqual([]);
    expect(macroSpellIds("/cast [combat] !31884")).toEqual([31884]);
    expect(macroSpellIds("/use [combat] 13")).toEqual([]);
    expect(macroPressedIds("/use [combat] 1009\n/cast 1003")).toEqual([1009, 1003]);
  });

  it("reads the name positions of #show, #showtooltip and /cancelaura", () => {
    expect(
      nameableArguments("#showtooltip [mod] Divine Steed; 1003\n#show 1004\n/cancelaura Bubble"),
    ).toEqual(["Divine Steed", "1003", "1004", "Bubble"]);
    expect(nameableArguments("#showtooltip\n/cast 1003")).toEqual([]);
  });
});

describe("template schema: raw macro lines", () => {
  it("refuses /castsequence anywhere in an everyClick line", () => {
    expect(issuesOf(everyClick("  /castsequence reset=combat 1001, 1002"))).toContain(
      "castsequence",
    );
  });

  it("refuses every line break but \\n: CR, VT, FF, U+0085, U+2028, U+2029", () => {
    expect(accepts(everyClick("/startattack\n/cast 1003"))).toBe(true);
    for (const separator of ["\r", "\v", "\f", "\u0085", "\u2028", "\u2029"]) {
      const name = `U+${separator.codePointAt(0)?.toString(16).padStart(4, "0")}`;
      expect(issuesOf(everyClick(`/startattack${separator}/cast 1003`)), name).toContain("U+2028");
      expect(issuesOf(everyClick(`/cast 1003${separator}`)), name).toContain("U+2028");
    }
  });

  it("refuses a line that is not a command, directive, comment or variable call", () => {
    for (const line of [
      "/startattack",
      "  /startattack",
      "#showtooltip\n/startattack",
      "#show 1003\n/cast 1003",
      "-- a comment\n/startattack",
      "=VarName\n/startattack",
      "/startattack\n\n/cast 1003",
    ]) {
      expect(accepts(everyClick(line)), JSON.stringify(line)).toBe(true);
    }
    expect(nonCommandLines("/startattack\nAvenging Wrath\n\n-- ok\n#showtooltip")).toEqual([
      "Avenging Wrath",
    ]);
    for (const line of [
      "Avenging Wrath",
      "hello raid",
      "/startattack\nAvenging Wrath",
      "#shows 1003\n/startattack",
      "- not a comment\n/startattack",
    ]) {
      expect(issuesOf(everyClick(line)), JSON.stringify(line)).toContain(
        "every line of macro text",
      );
    }
  });

  it("refuses Unicode format characters anywhere in macro text and in gates", () => {
    const formatCharacters = [
      0x00ad, 0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064,
      0xfeff,
    ].map((code) => String.fromCodePoint(code));
    const gated = (gate: string) =>
      base({ cooldowns: [{ spellId: 1005, gate, provenance: "author", reason: "r" }] });
    expect(accepts(everyClick("/startattack\n/cast 1003"))).toBe(true);
    expect(accepts(gated("mod:alt,combat"))).toBe(true);
    for (const ch of formatCharacters) {
      const name = `U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;
      expect(issuesOf(everyClick(`${ch}/cast 1003`)), name).toContain("format character");
      expect(issuesOf(everyClick(`/startattack\n/cast 10${ch}03`)), name).toContain(
        "format character",
      );
      expect(issuesOf(gated(`mod:alt,${ch}combat`)), name).toContain("format character");
    }
  });

  it("refuses a talent conditional with any prefix, on any line", () => {
    expect(accepts(everyClick("/cast [known:1003] 1003"))).toBe(true);
    for (const line of [
      "/cast [talent:7/1] 1003",
      "/cast [notalent:7/1] 1003",
      "/cast [mod:alt,notalent:7/1] 1003",
      "/startattack\n/cast [notalent : 7/1] 1003",
    ]) {
      expect(issuesOf(everyClick(line)), line).toContain("patch 10.0");
    }
  });

  it("refuses known: with a spell name in a line", () => {
    expect(accepts(everyClick("/cast [known:1003/1004] 1003"))).toBe(true);
    expect(issuesOf(everyClick("/cast [known:Divine Steed] 1003"))).toContain("numeric spell id");
    expect(issuesOf(everyClick("/cast [combat,noknown:Divine Steed] 1003"))).toContain(
      "numeric spell id",
    );
  });

  it("refuses ground targeting spelled either way", () => {
    expect(accepts(everyClick("/cast [@focus,harm] 1003"))).toBe(true);
    for (const line of [
      "/cast [@cursor] 1003",
      "/cast [target=cursor] 1003",
      "/cast [combat,target = cursor] 1003",
    ]) {
      expect(issuesOf(everyClick(line)), line).toContain("atCursor");
    }
  });

  it("refuses a spell name on every command line, not only the first", () => {
    expect(accepts(everyClick("/startattack\n/cast [combat] !1003"))).toBe(true);
    for (const line of [
      "/cast [combat] Avenging Wrath",
      "/startattack\n/cast Divine Steed",
      "/cast 1003\n/cast [combat] Divine Steed",
    ]) {
      expect(issuesOf(everyClick(line)), line).toContain("by id");
    }
  });

  it("refuses a name in #show, #showtooltip or /cancelaura, and accepts an id or nothing", () => {
    for (const line of [
      "#showtooltip\n/cast 1003",
      "#showtooltip 1003\n/cast 1003",
      "#show [mod] 1004; 1003\n/cast 1003",
      "/cancelaura 1004",
      "/cancelaura",
    ]) {
      expect(accepts(everyClick(line)), line).toBe(true);
    }
    for (const line of [
      "#showtooltip Avenging Wrath\n/cast 1003",
      "#show Avenging Wrath\n/cast 1003",
      "#showtooltip [mod] 1004; Avenging Wrath",
      "/cancelaura Divine Shield",
    ]) {
      expect(issuesOf(everyClick(line)), line).toContain("by id");
    }
  });

  it("refuses a trinket slot through /cast, and accepts it through /use", () => {
    expect(accepts(everyClick("/use [combat] 13"))).toBe(true);
    expect(accepts(everyClick("/use [combat,nochanneling] 14"))).toBe(true);
    for (const line of ["/cast 13", "/cast [combat] !14", "/castrandom 1003, 13"]) {
      expect(issuesOf(everyClick(line)), line).toContain("E_ITEM_VIA_CAST");
    }
  });

  it("refuses /use with a spell id or anything but a trinket slot", () => {
    for (const line of ["/use 1003", "/use [combat] !1003", "/userandom 13, 1003"]) {
      expect(issuesOf(everyClick(line)), line).toContain("E_SPELL_VIA_USE");
    }
  });
});

describe("template schema: gates", () => {
  const gated = (gate: string) =>
    base({ cooldowns: [{ spellId: 1005, gate, provenance: "author", reason: "r" }] });

  it("accepts a key, a macro state and a numeric known:", () => {
    expect(accepts(gated("mod:alt,combat"))).toBe(true);
    expect(accepts(gated("mod:alt,known:31884"))).toBe(true);
    expect(accepts(gated("mod:alt,known:31884/317872"))).toBe(true);
  });

  it("refuses a talent conditional with any prefix", () => {
    expect(issuesOf(gated("mod:alt,talent:7/1"))).toContain("patch 10.0");
    expect(issuesOf(gated("mod:alt,notalent:7/1"))).toContain("patch 10.0");
  });

  it("refuses known: with a name", () => {
    expect(issuesOf(gated("mod:alt,known:Avenging Wrath"))).toContain("numeric spell id");
    expect(issuesOf(gated("noknown:Avenging Wrath,mod:alt"))).toContain("numeric spell id");
    expect(issuesOf(gated("mod:alt,known:"))).toContain("numeric spell id");
  });

  it("refuses ';', line breaks, brackets and ground targeting", () => {
    expect(issuesOf(gated("mod:alt;combat"))).toContain("no ';'");
    expect(issuesOf(gated("mod:alt\ncombat"))).toContain("no line breaks");
    expect(issuesOf(gated("mod:alt\u2028combat"))).toContain("no line breaks");
    expect(issuesOf(gated("[mod:alt]"))).toContain("without brackets");
    expect(issuesOf(gated("mod:alt,target=cursor"))).toContain("atCursor");
    expect(issuesOf(gated("mod:alt,@cursor"))).toContain("atCursor");
  });
});

describe("template schema: provenance and verify", () => {
  it("parses a per-line source into path and sha", () => {
    expect(parseSourceRef(`${APL}#L10-L12`)).toEqual({
      path: "engine/class_modules/apl/apl_example.cpp",
      sha: "f8352efc",
      pathAtSha: APL,
    });
    expect(parseSourceRef("Storage.lua@942d137#L2873-L2880")?.pathAtSha).toBe(
      "Storage.lua@942d137",
    );
    expect(parseSourceRef("apl_example.cpp line 10")).toBeUndefined();
  });

  it("refuses a simc-apl line without a source, or with a malformed one", () => {
    expect(
      issuesOf(base({ priority: [{ spellId: 1001, role: "spender", provenance: "simc-apl" }] })),
    ).toContain("cites its source");
    expect(
      issuesOf(
        base({
          priority: [
            { spellId: 1001, role: "spender", provenance: "simc-apl", source: "apl line 10" },
          ],
        }),
      ),
    ).toContain("path@sha");
  });

  it("refuses a source whose path@sha is not in sources", () => {
    expect(issuesOf(base({ sources: [] }))).toContain("is not listed in sources");
  });

  it("refuses verify without a reason, and a reason without verify", () => {
    expect(
      issuesOf(
        base({
          priority: [{ spellId: 1001, role: "spender", provenance: "author", verify: true }],
        }),
      ),
    ).toContain("verifyReason");
    expect(
      issuesOf(
        base({
          priority: [
            { spellId: 1001, role: "spender", provenance: "author", verifyReason: "why not" },
          ],
        }),
      ),
    ).toContain("only meaningful");
  });
});

describe("template schema: wowlazymacros provenance", () => {
  const URL_OK = "https://wowlazymacros.com/t/example-fire-mage/12345";
  const cited = (source: string | undefined, sources = [`wowlazymacros: ${URL_OK} (a post)`]) =>
    base({
      sources,
      priority: [
        {
          spellId: 1001,
          role: "spender",
          provenance: "wowlazymacros",
          ...(source === undefined ? {} : { source }),
        },
      ],
    });

  it("accepts an https URL on wowlazymacros.com that is listed in sources", () => {
    expect(isWowlazymacrosUrl(URL_OK)).toBe(true);
    expect(isWowlazymacrosUrl("https://wowlazymacros.com")).toBe(true);
    expect(isWowlazymacrosUrl("https://wowlazymacros.com/t/a%20b?page=2#post_3")).toBe(true);
    expect(accepts(cited(URL_OK))).toBe(true);
  });

  it("refuses every other scheme, host, user info, port and stray character", () => {
    for (const url of [
      "http://wowlazymacros.com/t/x/1",
      "https://www.wowlazymacros.com/t/x/1",
      "https://evil.wowlazymacros.com/t/x/1",
      "https://wowlazymacros.com.evil.example/t/x/1",
      "https://wowlazymacros.com@evil.example/t/x/1",
      "https://user:pass@wowlazymacros.com/t/x/1",
      "https://wowlazymacros.com:8443/t/x/1",
      "https://wowlazymacros.com/t/x y",
      "https://wowlazymacros.com\\@evil.example",
      "https://wowlazymacros.com/t/'onmouseover",
      "https://wowlazymacros.com/t/%zz",
      "javascript:alert(1)",
      "//wowlazymacros.com/t/x/1",
      "HTTPS://WOWLAZYMACROS.COM/t/x/1",
    ]) {
      expect(isWowlazymacrosUrl(url), url).toBe(false);
      expect(issuesOf(cited(url, [`wowlazymacros: ${url}`])), url).toContain(
        "https URL on wowlazymacros.com",
      );
    }
  });

  it("refuses a wowlazymacros line without a source, or not listed in sources", () => {
    expect(issuesOf(cited(undefined))).toContain("cites its source as an https URL");
    expect(issuesOf(cited(URL_OK, []))).toContain("is not listed in sources");
  });
});

describe("template schema: what a sequence may press", () => {
  const excluded = [{ spellId: 1009, why: "interrupt", provenance: "author" as const }];

  it("refuses an excluded spell in aoe, cooldowns, stub or an everyClick line", () => {
    expect(accepts(base({ excluded }))).toBe(true);
    expect(
      issuesOf(base({ excluded, aoe: [{ spellId: 1009, role: "spender", provenance: "author" }] })),
    ).toContain("is excluded but pressed");
    expect(
      issuesOf(
        base({ excluded, cooldowns: [{ spellId: 1009, provenance: "author", reason: "test" }] }),
      ),
    ).toContain("is excluded but pressed");
    expect(
      issuesOf(
        base({
          excluded,
          stub: [
            {
              spellId: 1009,
              role: "utility",
              gate: "mod:shift,nochanneling",
              reason: "test",
              provenance: "author",
            },
          ],
        }),
      ),
    ).toContain("is excluded but pressed");
    expect(issuesOf(everyClick("/cast 1009", { excluded }))).toContain("is excluded but pressed");
  });

  it("counts /use of an excluded id as pressing it", () => {
    expect(issuesOf(everyClick("/use 1009", { excluded }))).toContain("is excluded but pressed");
    expect(issuesOf(everyClick("/startattack\n/use [combat] 1009", { excluded }))).toContain(
      "is excluded but pressed",
    );
  });

  it("refuses an aoe swap for a spell that is not in priority", () => {
    expect(
      accepts(
        base({ aoe: [{ spellId: 1004, role: "spender", swapFor: 1001, provenance: "author" }] }),
      ),
    ).toBe(true);
    expect(
      issuesOf(
        base({ aoe: [{ spellId: 1004, role: "spender", swapFor: 9999, provenance: "author" }] }),
      ),
    ).toContain("swapFor");
  });

  it("refuses a cooldown without a reason the player can read", () => {
    expect(accepts(base({ cooldowns: [{ spellId: 1005, provenance: "author" } as never] }))).toBe(
      false,
    );
  });

  it("refuses a cooldown that is also a priority line", () => {
    expect(
      issuesOf(base({ cooldowns: [{ spellId: 1001, provenance: "author", reason: "test" }] })),
    ).toContain("already in priority");
  });
});

describe("template schema: body cooldowns and W_COOLDOWN_NO_COMBAT", () => {
  const burst = (note?: string) =>
    base({
      priority: [
        {
          spellId: 1001,
          role: "burst",
          provenance: "author",
          ...(note === undefined ? {} : { note }),
        },
      ],
    });

  it("accepts a burst body line whose note says why W_COOLDOWN_NO_COMBAT does not apply", () => {
    expect(accepts(burst("W_COOLDOWN_NO_COMBAT does not apply: it is rotational."))).toBe(true);
  });

  it("refuses a burst body line without that note", () => {
    expect(issuesOf(burst())).toContain("W_COOLDOWN_NO_COMBAT");
    expect(issuesOf(burst("A rotational cooldown."))).toContain("W_COOLDOWN_NO_COMBAT");
  });
});

describe("template schema: ground targeting and the stub", () => {
  const stubLine = (overrides: Record<string, unknown> = {}) => ({
    spellId: 1004,
    role: "spender" as const,
    gate: "mod:ctrl,nochanneling",
    reason: "Hold Ctrl to cast it at the cursor.",
    provenance: "author" as const,
    ...overrides,
  });

  it("accepts a ground-targeted stub line with a modifier and nochanneling", () => {
    expect(accepts(base({ stub: [stubLine({ atCursor: true })] }))).toBe(true);
  });

  it("refuses swapFor on an atCursor line", () => {
    expect(
      accepts(
        base({ aoe: [{ spellId: 1004, role: "spender", swapFor: 1001, provenance: "author" }] }),
      ),
    ).toBe(true);
    expect(
      issuesOf(
        base({
          aoe: [
            { spellId: 1004, role: "spender", swapFor: 1001, atCursor: true, provenance: "author" },
          ],
        }),
      ),
    ).toContain("swapFor on an atCursor line");
  });

  it("refuses atCursor on an aoe or cooldowns line", () => {
    expect(
      issuesOf(
        base({ aoe: [{ spellId: 1004, role: "spender", atCursor: true, provenance: "author" }] }),
      ),
    ).toContain("never a body line");
    expect(
      issuesOf(
        base({
          cooldowns: [{ spellId: 1005, atCursor: true, reason: "r", provenance: "author" }],
        }),
      ),
    ).toContain("stub line with atCursor");
  });

  it("refuses a stub gate without a player-read modifier or nochanneling", () => {
    expect(issuesOf(base({ stub: [stubLine({ gate: "combat,nochanneling" })] }))).toContain(
      "modifier the player holds",
    );
    expect(issuesOf(base({ stub: [stubLine({ gate: "mod:ctrl" })] }))).toContain("nochanneling");
    expect(
      issuesOf(base({ stub: [stubLine({ gate: "mod:ctrl,nochanneling,@cursor" })] })),
    ).toContain("atCursor");
  });

  it("refuses a stub line that repeats a body or cooldowns spell", () => {
    expect(issuesOf(base({ stub: [stubLine({ spellId: 1001 })] }))).toContain(
      "already a stub, priority, aoe or cooldowns line",
    );
  });

  it("refuses stub lines alongside everyClick or cooldowns lines (E_CLICK_INTO_MACRO_BLOCKS)", () => {
    expect(
      issuesOf(
        base({
          stub: [stubLine()],
          everyClick: [{ line: "/startattack", provenance: "author" }],
        }),
      ),
    ).toContain("E_CLICK_INTO_MACRO_BLOCKS");
    expect(
      issuesOf(
        base({
          stub: [stubLine()],
          cooldowns: [{ spellId: 1005, gate: "mod:alt", reason: "r", provenance: "author" }],
        }),
      ),
    ).toContain("E_CLICK_INTO_MACRO_BLOCKS");
  });

  it("counts the stub as #showtooltip, each line, and /click with a 32-character name", () => {
    const one = [{ spellId: 2120, gate: "mod:ctrl,nochanneling", atCursor: true }];
    expect(STUB_NAME_ALLOWANCE).toBe(32);
    expect(stubMacroLength(one)).toBe(
      `#showtooltip\n/cast [mod:ctrl,nochanneling,@cursor] 2120\n/click ${"x".repeat(32)}`.length,
    );
  });

  it("refuses a stub macro over 255 characters, and accepts one at the limit", () => {
    const gate = `mod:shift,nochanneling,${"harm,".repeat(18)}exists`;
    const lines = (count: number) =>
      Array.from({ length: count }, (_, i) => stubLine({ spellId: 2001 + i, gate }));
    const fits = lines(1);
    expect(stubMacroLength(fits)).toBeLessThanOrEqual(MACRO_TEXT_LIMIT);
    expect(accepts(base({ stub: fits }))).toBe(true);
    const over = lines(3);
    expect(stubMacroLength(over)).toBeGreaterThan(MACRO_TEXT_LIMIT);
    expect(issuesOf(base({ stub: over }))).toContain("the limit is 255");
  });
});

describe("template schema: openers are max-level only", () => {
  const cap = LEVEL_CAP["12.1.0"] ?? 0;
  const spell = (spellId: number, role: string, unlock: Record<string, unknown>) => ({
    spellId,
    role,
    unlock,
    provenance: "author",
  });
  const opener = (spells: unknown[], minLevel = cap) =>
    base({ opener: { reset: "combat", minLevel, provenance: "author", spells } as never });
  const atLevel = (level: number) => ({ kind: "level", level });

  it("records the 12.1.0 level cap", () => {
    expect(cap).toBe(90);
  });

  it("accepts an opener whose spells are all known at the cap, with one kind of spell", () => {
    expect(
      accepts(opener([spell(1002, "builder", atLevel(10)), spell(1006, "builder", atLevel(cap))])),
    ).toBe(true);
    expect(
      accepts(
        opener([
          spell(1002, "builder", atLevel(10)),
          spell(1006, "builder", { kind: "talent", traitNodeId: 1, granted: true }),
        ]),
      ),
    ).toBe(true);
  });

  it("refuses an opener below the cap", () => {
    expect(
      issuesOf(
        opener([spell(1002, "builder", atLevel(10)), spell(1006, "builder", atLevel(10))], cap - 1),
      ),
    ).toContain("max-level only");
  });

  it("refuses an opener spell not known at the cap: a later level or an ungranted talent", () => {
    expect(
      issuesOf(
        opener([spell(1002, "builder", atLevel(10)), spell(1006, "builder", atLevel(cap + 1))]),
      ),
    ).toContain("stalls forever");
    expect(
      issuesOf(
        opener([
          spell(1002, "builder", atLevel(10)),
          spell(1006, "builder", { kind: "talent", traitNodeId: 1 }),
        ]),
      ),
    ).toContain("stalls forever");
  });

  it("refuses an opener without unlocks, or with the old minLevel", () => {
    expect(
      issuesOf(
        opener([
          { spellId: 1002, role: "builder", provenance: "author" },
          { spellId: 1006, role: "builder", provenance: "author" },
        ]),
      ),
    ).toContain("names its unlock");
    expect(
      issuesOf(
        opener([
          { ...spell(1002, "builder", atLevel(10)), minLevel: cap },
          spell(1006, "builder", atLevel(10)),
        ]),
      ),
    ).toContain("replaced by unlock");
  });

  it("refuses a spender mixed with a builder or a filler, and accepts builder with filler", () => {
    expect(
      accepts(opener([spell(1002, "builder", atLevel(10)), spell(1006, "filler", atLevel(10))])),
    ).toBe(true);
    expect(
      issuesOf(opener([spell(1002, "builder", atLevel(10)), spell(1006, "spender", atLevel(10))])),
    ).toContain("builders and spenders");
    expect(
      issuesOf(opener([spell(1002, "filler", atLevel(10)), spell(1006, "spender", atLevel(10))])),
    ).toContain("fillers and spenders");
  });

  it("refuses an opener for a game version with no recorded cap", () => {
    expect(
      issuesOf({
        ...opener([spell(1002, "builder", atLevel(10)), spell(1006, "builder", atLevel(10))]),
        gameVersion: "9.9.9",
      }),
    ).toContain("no level cap");
  });

  it("refuses a reset other than combat", () => {
    expect(
      accepts(
        base({
          opener: {
            reset: "10",
            minLevel: cap,
            provenance: "author",
            spells: [spell(1002, "builder", atLevel(10)), spell(1006, "builder", atLevel(10))],
          } as never,
        }),
      ),
    ).toBe(false);
  });
});

describe("template schema: talent unlock shape", () => {
  const talent = (unlock: Record<string, unknown>) =>
    base({
      priority: [{ spellId: 1001, role: "spender", unlock: unlock as never, provenance: "author" }],
    });

  it("accepts a point count with its currency, and a granted node with grantedVia", () => {
    expect(
      accepts(talent({ kind: "talent", traitNodeId: 1, spentRequired: 8, traitCurrencyId: 2800 })),
    ).toBe(true);
    expect(
      accepts(talent({ kind: "talent", traitNodeId: 1, granted: true, grantedVia: 1002 })),
    ).toBe(true);
  });

  it("refuses a point count without its currency, and a currency without a point count", () => {
    expect(issuesOf(talent({ kind: "talent", traitNodeId: 1, spentRequired: 8 }))).toContain(
      "names its currency",
    );
    expect(issuesOf(talent({ kind: "talent", traitNodeId: 1, traitCurrencyId: 2800 }))).toContain(
      "only meaningful with spentRequired",
    );
  });

  it("refuses grantedVia on a node not marked granted", () => {
    expect(issuesOf(talent({ kind: "talent", traitNodeId: 1, grantedVia: 1002 }))).toContain(
      "needs granted: true",
    );
  });

  it("labels a level, a granted node and any other talent line", () => {
    expect(unlockLabel({ kind: "level", level: 10 })).toBe("unlocks at level 10");
    expect(unlockLabel({ kind: "talent", traitNodeId: 1, granted: true })).toBe(LABEL_GRANTED);
    expect(LABEL_GRANTED).toBe("granted by the spec");
    expect(
      unlockLabel({ kind: "talent", traitNodeId: 1, spentRequired: 8, traitCurrencyId: 2800 }),
    ).toBe(LABEL_TALENT);
    expect(LABEL_TALENT).toBe("talent: skipped until you learn it");
  });
});

describe("shippable schema: a floor and an unlock on every line", () => {
  it("accepts a complete template", () => {
    expect(accepts(shippable(), ShippableTemplateSchema)).toBe(true);
    expect(() => parseTemplate(shippable())).not.toThrow();
  });

  it("refuses a template without minTemplateLevel or with a line without unlock", () => {
    expect(accepts(base())).toBe(true);
    const issues = issuesOf(base(), ShippableTemplateSchema);
    expect(issues).toContain("minTemplateLevel");
    expect(issues).toContain("how it unlocks");
    expect(() => parseTemplate(base())).toThrow();
    expect(
      issuesOf(
        shippable({
          cooldowns: [{ spellId: 1005, gate: "mod:alt", reason: "r", provenance: "author" }],
        }),
        ShippableTemplateSchema,
      ),
    ).toContain("how it unlocks");
  });

  it("refuses a floor below 10", () => {
    expect(accepts(shippable({ minTemplateLevel: 9 }), ShippableTemplateSchema)).toBe(false);
  });

  it(`refuses a template whose every body line unlocks above its floor plus ${FLOOR_REACH}`, () => {
    const body = (unlocks: Record<string, unknown>[]) =>
      shippable({
        priority: unlocks.map((unlock, i) => ({
          spellId: 2001 + i,
          role: "builder" as const,
          unlock: unlock as never,
          provenance: "author" as const,
        })),
      });
    expect(
      accepts(
        body([
          { kind: "level", level: 20 },
          { kind: "level", level: 40 },
        ]),
        ShippableTemplateSchema,
      ),
    ).toBe(true);
    expect(
      issuesOf(
        body([
          { kind: "level", level: 21 },
          { kind: "level", level: 40 },
        ]),
        ShippableTemplateSchema,
      ),
    ).toContain("press nothing");
    expect(
      issuesOf(
        body([
          { kind: "talent", traitNodeId: 1 },
          { kind: "talent", traitNodeId: 2 },
        ]),
        ShippableTemplateSchema,
      ),
    ).toContain("press nothing");
  });
});

describe("spell-data schema: unlocks and pressed spells must match the DB2 evidence", () => {
  const node = (
    traitNodeId: number,
    extra: Partial<TraitNodeEvidence> = {},
  ): TraitNodeEvidence => ({
    traitNodeId,
    traitTreeId: 1,
    nodeType: 0,
    traitSubTreeId: 0,
    entrySpellIds: [],
    overridesSpellId: 0,
    spentGates: [],
    granted: [],
    ...extra,
  });
  const row = (
    spellId: number,
    level: number | null,
    traitNodes: TraitNodeEvidence[],
    extra: Partial<SpellRow> = {},
  ): SpellRow => ({
    spellId,
    name: `Spell ${spellId}`,
    level,
    source: level === null ? "talent" : "spec",
    passive: false,
    iconFileDataId: spellId,
    spellLevels: [],
    traitNodes,
    ...extra,
  });
  const ROWS: SpellRow[] = [
    row(1001, 10, []),
    row(1002, null, [node(5001, { entrySpellIds: [1002] })]),
    row(1003, null, [
      node(5002, {
        entrySpellIds: [1003],
        spentGates: [
          { traitCondId: 1, traitCurrencyId: 2800, spentAmountRequired: 8 },
          { traitCondId: 2, traitCurrencyId: 2800, spentAmountRequired: 20 },
        ],
      }),
    ]),
    row(1004, null, [
      node(5003, { entrySpellIds: [1004], granted: [{ traitCondId: 3, grantedRanks: 1 }] }),
    ]),
    row(1005, null, [node(5004, { entrySpellIds: [1005, 1006] })]),
    row(1006, null, [node(5004, { entrySpellIds: [1005, 1006] })]),
    row(1007, 10, [], { passive: true }),
    // An active spell and the passive on a granted node that shares its name and icon.
    row(1008, null, [], { name: "Hammer", iconFileDataId: 77 }),
    row(
      1009,
      null,
      [node(5005, { entrySpellIds: [1009], granted: [{ traitCondId: 4, grantedRanks: 1 }] })],
      { name: "Hammer", iconFileDataId: 77, passive: true },
    ),
    row(1010, null, [], { name: "Hammer", iconFileDataId: 78 }),
  ];
  const schema = templateSchemaWithSpellData(ROWS);
  const withLine = (line: Record<string, unknown>) =>
    shippable({
      priority: [
        {
          spellId: 1001,
          role: "spender",
          unlock: { kind: "level", level: 10 },
          provenance: "author",
        },
        { role: "builder", provenance: "author", ...line } as never,
      ],
    });

  it("accepts the complete template against its rows", () => {
    expect(accepts(shippable(), schema)).toBe(true);
  });

  it("refuses a level unlock that is not the DB2 learn level, or on a talent", () => {
    expect(
      issuesOf(
        shippable({
          priority: [
            {
              spellId: 1001,
              role: "spender",
              unlock: { kind: "level", level: 9 },
              provenance: "author",
            },
          ],
        }),
        schema,
      ),
    ).toContain("learned at level 10");
    expect(
      issuesOf(withLine({ spellId: 1002, unlock: { kind: "level", level: 10 } }), schema),
    ).toContain("no DB2 learn level");
  });

  it("refuses a passive spell on any pressed line", () => {
    const passive = { spellId: 1007, unlock: { kind: "level", level: 10 } };
    expect(issuesOf(withLine(passive), schema)).toContain("is passive in DB2");
    expect(
      issuesOf(
        shippable({
          stub: [
            {
              spellId: 1007,
              role: "utility",
              gate: "mod:shift,nochanneling",
              reason: "r",
              unlock: { kind: "level", level: 10 },
              provenance: "author",
            },
          ],
        }),
        schema,
      ),
    ).toContain("is passive in DB2");
    expect(
      issuesOf(
        shippable({
          cooldowns: [
            {
              spellId: 1007,
              gate: "mod:alt,combat",
              reason: "r",
              unlock: { kind: "level", level: 10 },
              provenance: "author",
            },
          ],
        }),
        schema,
      ),
    ).toContain("is passive in DB2");
  });

  it("refuses a talent unlock naming a node the spell does not sit on", () => {
    expect(
      issuesOf(withLine({ spellId: 1002, unlock: { kind: "talent", traitNodeId: 9999 } }), schema),
    ).toContain("not a node of spell 1002");
  });

  it("requires spentRequired and traitCurrencyId to be the node's largest point gate", () => {
    const gated = (spentRequired?: number, traitCurrencyId?: number) =>
      withLine({
        spellId: 1003,
        unlock: {
          kind: "talent",
          traitNodeId: 5002,
          ...(spentRequired === undefined ? {} : { spentRequired }),
          ...(traitCurrencyId === undefined ? {} : { traitCurrencyId }),
        },
      });
    expect(accepts(gated(20, 2800), schema)).toBe(true);
    expect(issuesOf(gated(), schema)).toContain("gated at 20");
    expect(issuesOf(gated(8, 2800), schema)).toContain("gated at 20");
    expect(issuesOf(gated(20, 2801), schema)).toContain("traitCurrencyId must be 2800");
    expect(
      issuesOf(
        withLine({
          spellId: 1002,
          unlock: { kind: "talent", traitNodeId: 5001, spentRequired: 8, traitCurrencyId: 2800 },
        }),
        schema,
      ),
    ).toContain("no point gate");
  });

  it("requires granted exactly when the node is granted", () => {
    expect(
      accepts(
        withLine({ spellId: 1004, unlock: { kind: "talent", traitNodeId: 5003, granted: true } }),
        schema,
      ),
    ).toBe(true);
    expect(
      issuesOf(withLine({ spellId: 1004, unlock: { kind: "talent", traitNodeId: 5003 } }), schema),
    ).toContain("set granted: true");
    expect(
      issuesOf(
        withLine({ spellId: 1002, unlock: { kind: "talent", traitNodeId: 5001, granted: true } }),
        schema,
      ),
    ).toContain("not granted");
  });

  it("accepts grantedVia to a same-name, same-icon spell on the granted node, marked verify", () => {
    const via = (grantedVia: number, extra: Record<string, unknown> = {}) =>
      withLine({
        spellId: 1008,
        unlock: { kind: "talent", traitNodeId: 5005, granted: true, grantedVia },
        ...extra,
      });
    const verified = { verify: true, verifyReason: "inferred from name and icon" };
    expect(accepts(via(1009, verified), schema)).toBe(true);
    expect(issuesOf(via(1009), schema)).toContain("inferred from name and icon");
    expect(
      issuesOf(
        withLine({
          spellId: 1010,
          unlock: { kind: "talent", traitNodeId: 5005, granted: true, grantedVia: 1009 },
          ...verified,
        }),
        schema,
      ),
    ).toContain("does not share the name and icon");
    expect(
      issuesOf(
        withLine({
          spellId: 1009,
          unlock: { kind: "talent", traitNodeId: 5005, granted: true, grantedVia: 1009 },
          ...verified,
        }),
        schema,
      ),
    ).toContain("itself");
  });

  it("requires verify on a choice-node line", () => {
    const choice = { spellId: 1005, unlock: { kind: "talent", traitNodeId: 5004 } };
    expect(issuesOf(withLine(choice), schema)).toContain("is a choice");
    expect(
      accepts(
        withLine({ ...choice, verify: true, verifyReason: "Choice node 5004: a player has one." }),
        schema,
      ),
    ).toBe(true);
  });

  it("refuses a spell id that is not in the data", () => {
    expect(
      issuesOf(
        shippable({ excluded: [{ spellId: 4242, why: "test", provenance: "author" }] }),
        schema,
      ),
    ).toContain("not in the spell data");
  });
});
