import { describe, expect, it } from "vitest";

import {
  compile,
  compileVersion,
  simulate,
  type CompiledStep,
  type GseBlock,
  type LoopBlock,
  type SimulationClick,
  type SimulationOptions,
  type SimulationResult,
  type Version,
} from "../src/index";
import { exampleSequence } from "./helpers/gse3-inputs";

/**
 * Graders for `simulate()` — ticket M1-10 (the per-click analysis,
 * `docs/IMPLEMENTATION_PLAN.md` §6 `analysis/`). The implementer flips each
 * grader by hand: `it.fails(` → `it(`, and `it.fails.each(` → `it.each(`.
 *
 * Source read, never copied: TimothyLuke/GSE-Advanced-Macro-Compiler at
 * 942d1377059e0fc1b6f5e331975cadd1b300163d (master, 2026-09-12), the commit
 * the compiler graders mirror.
 *   GSE/API/Storage.lua  PCallCreateGSE3Button 2714-2930: an empty compiled
 *                        list programs no button (2715-2718); the secure
 *                        OnClick handler (2870-2922) fires spelllist[step]
 *                        (2898-2909), then advances `step` by one and wraps to
 *                        1 after the last step (2911-2916) — on every click,
 *                        whatever the lines did.
 * Nothing in that handler reads combat state: which of a stack's lines the
 * game actually casts is decided by WoW, not GSE (`docs/MACRO_CONVENTIONS.md`
 * §0, §2). What the simulator reports is therefore what the button *attempts*
 * per click, plus which lines are dormant — a plain `/cast <id>` of a spell
 * not known at the level is silently skipped and the pointer advances anyway
 * (§5.7, `docs/GLOSSARY.md` "Known / learned", "Click simulator").
 *
 * Every expected click table is a literal written out by hand from the
 * compiled step list documented for the input (Priority `1, 12, 123, 1234`
 * from the GSE wiki; Pause 2000 ms at 250 ms = 8 clicks from the glossary).
 * Nothing here is computed by the code under test. Spell ids are plain
 * integers; the one "unlock table" is synthetic and labelled — no game-data
 * claim is made. The one fixture used is the §1.4 synthetic sequence; a real
 * levelling capture is an M0-04 gap noted in the ticket report.
 */

const KNOWN_ALL = new Set([133, 116, 5143, 44425, 30451, 1449, 12042]);

function macro(text: string): GseBlock {
  return { Type: "Action", type: "macro", macro: text };
}

function cast(id: number): GseBlock {
  return macro(`/cast ${id}`);
}

function pause(clicks: number): GseBlock {
  return { Type: "Pause", Clicks: clicks };
}

function loop(
  config: { Repeat?: string | number; StepFunction?: string },
  ...children: GseBlock[]
): LoopBlock {
  const block: LoopBlock = { Type: "Loop", ...config };
  children.forEach((child, index) => {
    block[String(index + 1)] = child;
  });
  return block;
}

function version(...actions: GseBlock[]): Version {
  return { Actions: actions };
}

function run(actions: GseBlock[], options: SimulationOptions): SimulationResult {
  return simulate(compile(version(...actions)), options);
}

/** `[click, step, attempted, dormant]` rows, the hand-written form of a walk. */
type Row = [click: number, step: number, attempted: string[], dormant: string[]];

function rows(result: SimulationResult): Row[] {
  return result.clicks.map((entry) => [entry.click, entry.step, entry.attempted, entry.dormant]);
}

function rowsOf(table: Row[]): SimulationClick[] {
  return table.map(([click, step, attempted, dormant]) => ({ click, step, attempted, dormant }));
}

describe("SimulationResult shape (docs/IMPLEMENTATION_PLAN.md §6 analysis/; src/index.ts)", () => {
  // Today every call throws NotImplementedError("M1-10") — the seam the
  // implementer fills — so every it.fails below fails for that one reason.
  it("returns one entry per click, numbered from 1, naming the 1-based compiled step and its lines (M1-10)", () => {
    const compiled = compile(version(cast(133), cast(116), cast(5143)));
    const result = simulate(compiled, { clicks: 3, level: 10, knownSpells: KNOWN_ALL });
    expect(result.clicks).toEqual(
      rowsOf([
        [1, 1, ["/cast 133"], []],
        [2, 2, ["/cast 116"], []],
        [3, 3, ["/cast 5143"], []],
      ]),
    );
    expect(result.clicks.map((entry) => entry.step)).toEqual(compiled.map((step) => step.index));
  });

  it("carries exactly click, step, attempted and dormant per click — no timing field (M1-10)", () => {
    // A Pause is not a timer (docs/GLOSSARY.md): a click has a count, never a
    // duration, so nothing here may compute wall-clock time from MS (AGENTS.md).
    const result = run([cast(133), pause(2)], { clicks: 3, knownSpells: KNOWN_ALL });
    for (const entry of result.clicks) {
      expect(Object.keys(entry).sort()).toEqual(["attempted", "click", "dormant", "step"]);
    }
  });

  it("walks nothing for clicks: 0 but still discloses what it does not model (M1-10)", () => {
    const result = run([cast(133)], { clicks: 0, knownSpells: KNOWN_ALL });
    expect(result.clicks).toEqual([]);
    expect(result.notModelled.length).toBeGreaterThan(0);
  });

  it("walks nothing for an empty compiled list: GSE programs no button (Storage.lua:2715-2718) (M1-10)", () => {
    const result = simulate([], { clicks: 5, knownSpells: KNOWN_ALL });
    expect(result.clicks).toEqual([]);
    expect(result.notModelled.length).toBeGreaterThan(0);
  });

  it.each([
    ["-1", -1],
    ["1.5", 1.5],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
  ])("rejects clicks = %s with a RangeError (M1-10)", (_label, clicks) => {
    // `compileVersion` rejects a bad clickRateMs the same way (src/compiler/index.ts).
    const compiled = compile(version(cast(133)));
    expect(() => simulate(compiled, { clicks })).toThrow(RangeError);
  });

  it("never mutates the compiled steps and returns fresh line arrays (M1-10)", () => {
    const compiled: CompiledStep[] = compile(version(cast(133), pause(2), cast(5143)));
    const before = structuredClone(compiled);
    const result = simulate(compiled, { clicks: 4, level: 10, knownSpells: new Set([133]) });
    expect(compiled).toEqual(before);
    const first = result.clicks[0];
    const last = result.clicks[3];
    expect(first?.attempted).toEqual(["/cast 133"]);
    expect(first?.attempted).not.toBe(compiled[0]?.lines);
    expect(last?.dormant).toEqual(["/cast 5143"]);
    expect(last?.dormant).not.toBe(last?.attempted);
  });
});

describe("the per-click walk (Storage.lua OnClick handler 2894-2918)", () => {
  it("advances one step per click whatever the lines do — the pointer never stalls (M1-10)", () => {
    // MACRO_CONVENTIONS.md §0: GSE advances its own pointer every click
    // regardless of success. Four unknown spells still walk 1, 2, 3, 4.
    const result = run([cast(133), cast(116), cast(5143), cast(44425)], {
      clicks: 4,
      level: 1,
      knownSpells: new Set<number>(),
    });
    expect(rows(result)).toEqual([
      [1, 1, ["/cast 133"], ["/cast 133"]],
      [2, 2, ["/cast 116"], ["/cast 116"]],
      [3, 3, ["/cast 5143"], ["/cast 5143"]],
      [4, 4, ["/cast 44425"], ["/cast 44425"]],
    ]);
  });

  it("wraps to step 1 after the last step (2911-2916) (M1-10)", () => {
    const result = run([cast(133), cast(116), cast(5143)], { clicks: 7, knownSpells: KNOWN_ALL });
    expect(result.clicks.map((entry) => [entry.click, entry.step])).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 1],
      [5, 2],
      [6, 3],
      [7, 1],
    ]);
    expect(result.clicks[6]?.attempted).toEqual(["/cast 133"]);
  });

  it("walks a Priority loop of four as 1, 12, 123, 1234 — one step per click (M1-10)", () => {
    // GSE wiki "Priority": 1 · 1 2 · 1 2 3 · 1 2 3 4, ten steps; each digit is
    // one click (compiler graders, Storage.lua 2500-2531). Written out by hand.
    const result = run(
      [loop({ StepFunction: "Priority" }, cast(133), cast(116), cast(5143), cast(44425))],
      { clicks: 10, knownSpells: KNOWN_ALL },
    );
    expect(result.clicks.map((entry) => entry.attempted.join("\n"))).toEqual([
      "/cast 133",
      "/cast 133",
      "/cast 116",
      "/cast 133",
      "/cast 116",
      "/cast 5143",
      "/cast 133",
      "/cast 116",
      "/cast 5143",
      "/cast 44425",
    ]);
    expect(result.clicks.map((entry) => entry.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("walks the §1.4 fixture's compiled version: 12 clicks written out by hand (M1-10)", () => {
    // fixtures/sequence_62_3307_12.1.0_synthetic.gse3 (consent: synthetic —
    // structure evidence, no wire-format claim here). Versions[1].Actions:
    //   1  Action  /cast 30451
    //   2  Pause   Clicks 2                    → two blank clicks
    //   3  Loop    Priority, Repeat 2, [/cast 5143, /cast 44425]
    //                                          → 1 · 1 2, twice: 5143 5143 44425 5143 5143 44425
    //   4  If      =GSE.V["Burst"]()  [1] /cast 12042  [2] /cast 1449
    //                                          → no ifBranches given: the false branch, /cast 1449
    // Ten steps; clicks 11 and 12 wrap to steps 1 and 2. Known at the chosen
    // level: 30451 and 5143 only, so 44425 and 1449 are dormant.
    const sequence = exampleSequence();
    const active = sequence.Versions["1"];
    expect(active).toBeDefined();
    const compiled = compileVersion(active as Version, { versionKey: 1 });
    expect(compiled.stepCount).toBe(10);
    const result = simulate(compiled.steps, {
      clicks: 12,
      level: 10,
      knownSpells: new Set([30451, 5143]),
    });
    expect(rows(result)).toEqual([
      [1, 1, ["/cast 30451"], []],
      [2, 2, [], []],
      [3, 3, [], []],
      [4, 4, ["/cast 5143"], []],
      [5, 5, ["/cast 5143"], []],
      [6, 6, ["/cast 44425"], ["/cast 44425"]],
      [7, 7, ["/cast 5143"], []],
      [8, 8, ["/cast 5143"], []],
      [9, 9, ["/cast 44425"], ["/cast 44425"]],
      [10, 10, ["/cast 1449"], ["/cast 1449"]],
      [11, 1, ["/cast 30451"], []],
      [12, 2, [], []],
    ]);
  });
});

describe("dormant lines (docs/MACRO_CONVENTIONS.md §5.7; GLOSSARY 'Known / learned')", () => {
  it("a plain /cast <id> whose id is not in knownSpells is attempted and reported dormant (M1-10)", () => {
    const result = run([cast(133), cast(5143)], {
      clicks: 2,
      level: 5,
      knownSpells: new Set([133]),
    });
    expect(rows(result)).toEqual([
      [1, 1, ["/cast 133"], []],
      [2, 2, ["/cast 5143"], ["/cast 5143"]],
    ]);
  });

  it("a /cast <id> whose id is known is never dormant (positive control) (M1-10)", () => {
    const result = run([cast(133), cast(5143)], {
      clicks: 2,
      level: 5,
      knownSpells: new Set([133, 5143]),
    });
    expect(result.clicks.map((entry) => entry.dormant)).toEqual([[], []]);
  });

  it("a [known:<id>]-gated /cast is graded on the same id (§5.7 row 3) (M1-10)", () => {
    const gated = macro("/cast [known:5143] 5143");
    const unknown = run([gated], { clicks: 1, knownSpells: new Set([133]) });
    expect(unknown.clicks[0]?.dormant).toEqual(["/cast [known:5143] 5143"]);
    const known = run([gated], { clicks: 1, knownSpells: new Set([133, 5143]) });
    expect(known.clicks[0]?.attempted).toEqual(["/cast [known:5143] 5143"]);
    expect(known.clicks[0]?.dormant).toEqual([]);
  });

  it("a spell block (type: spell) is graded like its compiled /cast <id> line (M1-10)", () => {
    const block: GseBlock = { Type: "Action", type: "spell", spell: 5143 };
    const unknown = run([block], { clicks: 1, knownSpells: new Set([133]) });
    expect(unknown.clicks[0]?.attempted).toEqual(["/cast 5143"]);
    expect(unknown.clicks[0]?.dormant).toEqual(["/cast 5143"]);
    const known = run([block], { clicks: 1, knownSpells: new Set([5143]) });
    expect(known.clicks[0]?.dormant).toEqual([]);
  });

  it.each([["/startattack"], ["/use 13"], ["/targetenemy [noharm][dead]"], ["/stopcasting"]])(
    "a line naming no spell id, %s, is never dormant (M1-10)",
    (line) => {
      const result = run([macro(line)], { clicks: 1, level: 1, knownSpells: new Set<number>() });
      expect(result.clicks[0]?.attempted).toEqual([line]);
      expect(result.clicks[0]?.dormant).toEqual([]);
    },
  );

  it("a multi-line stack reports only its unknown lines dormant, in stack order (M1-10)", () => {
    const stack = macro("/startattack\n/cast 5143\n/cast 133\n/cast 44425");
    const result = run([stack], { clicks: 1, level: 10, knownSpells: new Set([133]) });
    expect(result.clicks[0]?.attempted).toEqual([
      "/startattack",
      "/cast 5143",
      "/cast 133",
      "/cast 44425",
    ]);
    expect(result.clicks[0]?.dormant).toEqual(["/cast 5143", "/cast 44425"]);
  });

  // A synthetic unlock table — not game data. `@gse/wow-data` derives the real
  // one per game_version; here it only shows that dormancy follows the known
  // set the caller resolves for the level: below the unlock level the line is
  // dormant, at it and above it is attempted for real.
  const SYNTHETIC_UNLOCKS: Record<number, number> = { 133: 1, 5143: 12, 44425: 20 };
  const knownAt = (level: number): Set<number> =>
    new Set(
      Object.entries(SYNTHETIC_UNLOCKS)
        .filter(([, unlock]) => unlock <= level)
        .map(([id]) => Number(id)),
    );

  it.each([
    [11, ["/cast 5143", "/cast 44425"]],
    [12, ["/cast 44425"]],
    [13, ["/cast 44425"]],
    [19, ["/cast 44425"]],
    [20, []],
    [21, []],
  ])(
    "at level %i the dormant lines are %j — active at and after the unlock level (M1-10)",
    (level, dormant) => {
      const stack = macro("/cast 133\n/cast 5143\n/cast 44425");
      const result = run([stack], { clicks: 1, level, knownSpells: knownAt(level) });
      expect(result.clicks[0]?.attempted).toEqual(["/cast 133", "/cast 5143", "/cast 44425"]);
      expect(result.clicks[0]?.dormant).toEqual(dormant);
    },
  );

  it("with no knownSpells, reports nothing dormant and discloses that spell knowledge was not checked (M1-10)", () => {
    // Absent means unknown, not max level — the validator's reading of the
    // same context (`W_NO_LEVEL_CONTEXT`, src/validator/index.ts).
    const result = run([cast(133), cast(5143)], { clicks: 2 });
    expect(result.clicks.map((entry) => entry.dormant)).toEqual([[], []]);
    expect(
      result.notModelled.some((line) => /known spells|spell knowledge|level/i.test(line)),
    ).toBe(true);
  });
});

describe("Pause clicks (docs/GSE_FORMAT.md §2.4; GLOSSARY 'Pause'; AGENTS.md)", () => {
  it("a Pause{Clicks=2} is two clicks that attempt nothing and are not dormant (M1-10)", () => {
    const result = run([cast(133), pause(2), cast(116)], {
      clicks: 4,
      level: 10,
      knownSpells: KNOWN_ALL,
    });
    expect(rows(result)).toEqual([
      [1, 1, ["/cast 133"], []],
      [2, 2, [], []],
      [3, 3, [], []],
      [4, 4, ["/cast 116"], []],
    ]);
  });

  it("Pause MS 2000 at 250 ms walks as 8 blank clicks, at 100 ms as 20 (M1-10)", () => {
    // GLOSSARY: "A 2000 ms pause at 250 ms is 8 steps". The count comes from
    // the compiled list (ceil(MS / clickRate), the documented intent), never
    // from MS alone: the walk only sees steps.
    const model = version(cast(133), { Type: "Pause", MS: 2000 }, cast(116));
    const at250 = simulate(compile(model, { clickRateMs: 250 }), {
      clicks: 10,
      knownSpells: KNOWN_ALL,
    });
    expect(at250.clicks.map((entry) => entry.attempted)).toEqual([
      ["/cast 133"],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      ["/cast 116"],
    ]);
    expect(at250.clicks.map((entry) => entry.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const at100 = simulate(compile(model, { clickRateMs: 100 }), {
      clicks: 22,
      knownSpells: KNOWN_ALL,
    });
    expect(at100.clicks.filter((entry) => entry.attempted.length === 0)).toHaveLength(20);
    expect(at100.clicks[21]?.attempted).toEqual(["/cast 116"]);
  });

  it("reports upstream's 1000 ms reading alongside: 4 clicks in the game today for MS 2000 at 250 ms (control)", () => {
    // Storage.lua:2555-2556 (MS bug): the compiler already exposes both counts
    // (W_PAUSE_MS); this control pins what the walk above is built on.
    const result = compileVersion(version(cast(133), { Type: "Pause", MS: 2000 }, cast(116)), {
      clickRateMs: 250,
    });
    expect(result.pauses).toEqual([{ blockPath: "2", clicks: 8, upstreamClicks: 4 }]);
    expect(result.findings.map((finding) => finding.ruleId)).toContain("W_PAUSE_MS");
  });
});

describe("the disclosure (AGENTS.md 'No combat-state claims'; MACRO_CONVENTIONS.md §0, §2)", () => {
  // §2: conditionals cannot express cooldown remaining, buff/debuff presence
  // or duration, health, mana, resources, combo points, enemy count, DoT
  // timers. GLOSSARY "Click simulator": does not model cooldowns or resources
  // and says so. One line per topic, wording the implementer's.
  it.each([
    ["cooldowns", /cooldown/i],
    ["buffs and debuffs", /buff/i],
    ["health", /health/i],
    ["resources", /resource|mana/i],
    ["enemy count", /enemy count|target count|number of (enemies|targets)/i],
    ["which line of a stack the game casts", /first castable|which line|GCD/i],
  ])("says it does not model %s (M1-10)", (_topic, pattern) => {
    const result = run([cast(133)], { clicks: 1, level: 10, knownSpells: KNOWN_ALL });
    expect(result.notModelled.some((line) => pattern.test(line))).toBe(true);
  });

  it("discloses the same combat-state limits for every input, level and click count (M1-10)", () => {
    const a = run([cast(133)], { clicks: 1, level: 10, knownSpells: KNOWN_ALL });
    const b = run([loop({ StepFunction: "Priority" }, cast(133), cast(5143)), pause(3)], {
      clicks: 40,
      level: 80,
      knownSpells: KNOWN_ALL,
    });
    expect(b.notModelled).toEqual(a.notModelled);
    expect(a.notModelled.every((line) => typeof line === "string" && line.trim() !== "")).toBe(
      true,
    );
  });
});
