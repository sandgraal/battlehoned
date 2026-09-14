import { afterEach, describe, expect, it, vi } from "vitest";

import {
  compile,
  compileVersion,
  EmbedNotFoundError,
  type CompiledStep,
  type CompileOptions,
  type CompileResult,
  type Finding,
  type GseBlock,
  type LoopBlock,
  type Version,
} from "../src/index";

/**
 * Graders for the compiler simulator — M1-05T, flipped by M1-05.
 *
 * Source read, never copied: TimothyLuke/GSE-Advanced-Macro-Compiler at
 * 942d1377059e0fc1b6f5e331975cadd1b300163d (master, 2026-09-12).
 *   GSE/API/Storage.lua             processRepeats 2451-2480, GSE.processAction 2482-2652,
 *                                   GSE.CompileTemplate 2655-2712, GSE.CompileMacroText 3230
 *   GSE/API/StringFunctions.lua     GSE.FlattenTable 655
 *   GSE/API/CharacterFunctions.lua  GSE.GetGCD 34, GSE.GetClickRate 201
 * The commit docs/GSE_FORMAT.md cites (81c48f17) has the same code 50 lines
 * higher: processAction at 2432, the Pause `MS` quirk at 2505.
 *
 * Every expected step list is a literal walked out on paper from that code,
 * with the walk written next to it. Nothing here is computed by the code under
 * test. The inputs are version models, not wire-format claims: step math runs
 * on a decoded model, so no export string is involved.
 *
 * Where current GSE and the docs disagree, the conductor's rulings on M1-05T
 * (2026-09-13) apply: the simulator mirrors Storage.lua at 942d137, so the
 * step count it shows equals the game's. The one exception is a numeric Pause
 * MS, which uses the documented ceil(MS / clickRate) and exposes upstream's
 * count alongside.
 *
 * How a step is written down: its macro lines joined with "\n". A Pause click
 * fires no lines (upstream inserts `{type="click"}`, Storage.lua:2561) and is
 * written CLICK. Paths are the dotted block paths upstream attaches
 * (Storage.lua:2490, 2605, 2609, 2617): top-level Actions are "1", "2", …; a
 * Loop child appends ".n"; an If branch appends ".1" or ".2", then ".n".
 */

const CLICK = "<click>";
const R = "/startattack";
const C1 = "/cast 1";
const C2 = "/cast 2";
const C3 = "/cast 3";
const C4 = "/cast 4";
const C5 = "/cast 5";
const C6 = "/cast 6";

function shown(steps: readonly CompiledStep[]): string[] {
  return steps.map((step) => (step.lines.length === 0 ? CLICK : step.lines.join("\n")));
}

/** One source per macro line; every action step whose path is checked here is one line. */
function paths(steps: readonly CompiledStep[]): string[] {
  return steps.map((step) => step.sources.join(","));
}

function clicks(count: number): string[] {
  return Array.from({ length: count }, () => CLICK);
}

function macro(text: string): GseBlock {
  return { Type: "Action", type: "macro", macro: text };
}

function cast(id: number): GseBlock {
  return macro(`/cast ${id}`);
}

function repeatBlock(text: string, interval?: number | string): GseBlock {
  return interval === undefined
    ? { Type: "Repeat", type: "macro", macro: text }
    : { Type: "Repeat", type: "macro", macro: text, Interval: interval };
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

function findingsFor(result: CompileResult, ruleId: string): Finding[] {
  return result.findings.filter((finding) => finding.ruleId === ruleId);
}

function only<T>(items: readonly T[]): T {
  expect(items).toHaveLength(1);
  return items[0] as T;
}

/** mulberry32 — a deterministic [0, 1) generator for the injected-RNG seam. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("implicit outer Loop (Storage.lua GSE.CompileTemplate 2655-2712)", () => {
  // CompileTemplate wraps Actions in {Type="Loop", Repeat="1"} (2703-2704) with
  // no StepFunction, so the top level takes the Sequential branch (2540-2543)
  // exactly once. It reads only Actions, InbuiltVariables and Variables (2709).

  it.fails(
    "compiles top-level Actions once, in order, as a Sequential Loop{Repeat=1} (M1-05)",
    () => {
      const steps = compile(version(cast(1), cast(2), cast(3)));
      expect(shown(steps)).toEqual([C1, C2, C3]);
      expect(paths(steps)).toEqual(["1", "2", "3"]);
    },
  );

  it.fails("adds no repetition of its own around a top-level Loop (M1-05)", () => {
    const steps = compile(version(loop({ Repeat: "2" }, cast(1), cast(2))));
    expect(shown(steps)).toEqual([C1, C2, C1, C2]);
    expect(paths(steps)).toEqual(["1.1", "1.2", "1.1", "1.2"]);
  });

  it.fails("compiles an empty Actions array to no steps (M1-05)", () => {
    // `#macro.Actions < 1` returns {} (2656).
    const result = compileVersion(version());
    expect(result.steps).toEqual([]);
    expect(result.stepCount).toBe(0);
  });

  it.fails("never compiles the inert GSE2 KeyPress and KeyRelease (M1-05)", () => {
    const withLegacy: Version = {
      KeyPress: ["/startattack"],
      KeyRelease: ["/stopattack"],
      Actions: [cast(1)],
    };
    expect(shown(compile(withLegacy))).toEqual([C1]);
  });

  it.fails(
    "returns from compile() exactly compileVersion().steps, counted by stepCount (M1-05)",
    () => {
      const priority = version(
        loop({ StepFunction: "Priority" }, cast(1), cast(2), cast(3), cast(4)),
      );
      const result = compileVersion(priority);
      expect(result.stepCount).toBe(10);
      expect(result.steps).toHaveLength(10);
      expect(compile(priority)).toEqual(result.steps);
    },
  );

  it.fails(
    "ignores a version-level StepFunction and raises W_VERSION_STEPFUNCTION_IGNORED (M1-05)",
    () => {
      // The implicit Loop gets only Type and Repeat (2703-2704); nothing reads the
      // version's StepFunction, so "Priority" here still runs 1 2 3 once. With no
      // versionKey, a version-level finding has no blockPath (conductor ruling on
      // M1-05T; validate() passes the key).
      const model: Version = { StepFunction: "Priority", Actions: [cast(1), cast(2), cast(3)] };
      const before = structuredClone(model);
      const result = compileVersion(model);
      expect(shown(result.steps)).toEqual([C1, C2, C3]);
      const warning = only(findingsFor(result, "W_VERSION_STEPFUNCTION_IGNORED"));
      expect(warning.severity).toBe("warning");
      expect(warning.blockPath).toBeUndefined();
      expect(warning.message).toMatch(/\S/);
      expect(model).toEqual(before);
    },
  );

  it.fails(
    "puts versionKey on version-level findings and keeps block paths inside the version (M1-05)",
    () => {
      // versionKey 3: W_VERSION_STEPFUNCTION_IGNORED carries blockPath "3", while
      // the one-click Pause at Actions[2] still reports "2" and the steps keep
      // sources "1" and "3" (conductor ruling on M1-05T).
      const model: Version = {
        StepFunction: "Priority",
        Actions: [cast(1), { Type: "Pause", Clicks: 1 }, cast(3)],
      };
      const result = compileVersion(model, { versionKey: 3 });
      expect(shown(result.steps)).toEqual([C1, C3]);
      expect(paths(result.steps)).toEqual(["1", "3"]);
      expect(only(findingsFor(result, "W_VERSION_STEPFUNCTION_IGNORED"))).toMatchObject({
        severity: "warning",
        blockPath: "3",
      });
      expect(only(findingsFor(result, "W_PAUSE_NOOP")).blockPath).toBe("2");
    },
  );

  it.fails(
    "raises no W_VERSION_STEPFUNCTION_IGNORED when the version has no StepFunction (M1-05)",
    () => {
      const result = compileVersion(version(cast(1), cast(2), cast(3)));
      expect(shown(result.steps)).toEqual([C1, C2, C3]);
      expect(findingsFor(result, "W_VERSION_STEPFUNCTION_IGNORED")).toEqual([]);
    },
  );
});

describe("Sequential and Loop Repeat (Storage.lua 2495-2498, 2540-2543)", () => {
  // `loop = tonumber(action.Repeat)`; nil or < 1 becomes 1. Each repetition
  // copies the children in order; a Loop without a StepFunction is Sequential.

  it.fails("expands Sequential 4 children × Repeat 2 to 1 2 3 4 1 2 3 4 (M1-05)", () => {
    const steps = compile(
      version(
        loop({ Repeat: "2", StepFunction: "Sequential" }, cast(1), cast(2), cast(3), cast(4)),
      ),
    );
    expect(shown(steps)).toEqual([C1, C2, C3, C4, C1, C2, C3, C4]);
    expect(paths(steps)).toEqual(["1.1", "1.2", "1.3", "1.4", "1.1", "1.2", "1.3", "1.4"]);
  });

  it.fails.each([
    { label: "absent", config: {}, expected: [C1, C2, C3] },
    { label: '"0", coerced to 1', config: { Repeat: "0" }, expected: [C1, C2, C3] },
    { label: '"-2", coerced to 1', config: { Repeat: "-2" }, expected: [C1, C2, C3] },
    { label: '"1"', config: { Repeat: "1" }, expected: [C1, C2, C3] },
    {
      label: "3 as a number",
      config: { Repeat: 3 },
      expected: [C1, C2, C3, C1, C2, C3, C1, C2, C3],
    },
  ])(
    "runs a Loop with Repeat $label and no StepFunction Sequentially (M1-05)",
    ({ config, expected }) => {
      expect(shown(compile(version(loop(config, cast(1), cast(2), cast(3)))))).toEqual(expected);
    },
  );
});

describe("Priority and ReversePriority (Storage.lua 2500-2531)", () => {
  // Priority walk, starting limit = 1, step = 1, for n(n+1)/2 iterations:
  //   emit child[step]; if step == limit then limit = limit % n + 1, step = 1
  //                     else step = step + 1
  // n = 4:   1 | 1 2 | 1 2 3 | 1 2 3 4            → 10 steps
  //
  // ReversePriority walk, starting limit = 1, step = 1:
  //   emit child[step]; if step == 1 then limit = limit % n + 1, step = limit
  //                     else step = step - 1
  // n = 4:   1 | 2 1 | 3 2 1 | 4 3 2 1            → 10 steps
  //
  // limit and step are locals inside the Repeat loop (2501-2503), so every
  // repetition restarts the walk.

  it.fails("expands Priority over 4 children to 1, 1 2, 1 2 3, 1 2 3 4 — 10 steps (M1-05)", () => {
    const steps = compile(
      version(loop({ StepFunction: "Priority" }, cast(1), cast(2), cast(3), cast(4))),
    );
    expect(shown(steps)).toEqual([C1, C1, C2, C1, C2, C3, C1, C2, C3, C4]);
    expect(paths(steps)).toEqual([
      "1.1",
      "1.1",
      "1.2",
      "1.1",
      "1.2",
      "1.3",
      "1.1",
      "1.2",
      "1.3",
      "1.4",
    ]);
  });

  it.fails(
    "expands ReversePriority over 4 children to 1, 2 1, 3 2 1, 4 3 2 1 — 10 steps (M1-05)",
    () => {
      const steps = compile(
        version(loop({ StepFunction: "ReversePriority" }, cast(1), cast(2), cast(3), cast(4))),
      );
      expect(shown(steps)).toEqual([C1, C2, C1, C3, C2, C1, C4, C3, C2, C1]);
      expect(paths(steps)).toEqual([
        "1.1",
        "1.2",
        "1.1",
        "1.3",
        "1.2",
        "1.1",
        "1.4",
        "1.3",
        "1.2",
        "1.1",
      ]);
    },
  );

  it.fails("restarts the Priority walk on every Repeat: 3 children × 2 = 12 steps (M1-05)", () => {
    // 1 | 1 2 | 1 2 3 || 1 | 1 2 | 1 2 3
    const steps = compile(
      version(loop({ Repeat: "2", StepFunction: "Priority" }, cast(1), cast(2), cast(3))),
    );
    expect(shown(steps)).toEqual([C1, C1, C2, C1, C2, C3, C1, C1, C2, C1, C2, C3]);
  });

  it.fails.each([
    { stepFunction: "Priority", n: 1, count: 1 },
    { stepFunction: "Priority", n: 2, count: 3 },
    { stepFunction: "Priority", n: 3, count: 6 },
    { stepFunction: "Priority", n: 5, count: 15 },
    { stepFunction: "ReversePriority", n: 1, count: 1 },
    { stepFunction: "ReversePriority", n: 2, count: 3 },
    { stepFunction: "ReversePriority", n: 3, count: 6 },
    { stepFunction: "ReversePriority", n: 5, count: 15 },
  ])(
    "compiles $stepFunction over $n children to $count steps (M1-05)",
    ({ stepFunction, n, count }) => {
      const children = Array.from({ length: n }, (_, index) => cast(index + 1));
      const result = compileVersion(version(loop({ StepFunction: stepFunction }, ...children)));
      expect(result.stepCount).toBe(count);
      expect(result.steps).toHaveLength(count);
    },
  );
});

describe("Random (Storage.lua 2534-2539)", () => {
  // n times: draw one of the remaining children uniformly, emit it, remove it —
  // a shuffle without replacement. Graded as an invariant under an injected
  // seeded RNG, never as an exact order.
  //
  // With Repeat > 1 the draws have already emptied the one child list built
  // before the Repeat loop, so every later repetition emits nothing. The
  // simulator mirrors that and raises W_RANDOM_REPEAT (conductor ruling on
  // M1-05T).
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const nestedChildren = (): GseBlock[] => [
    cast(1),
    loop({ StepFunction: "Sequential" }, cast(21), cast(22)),
    cast(3),
    cast(4),
  ];
  // A Loop child's result is one element of its parent's list (2492), so it
  // stays contiguous wherever the shuffle puts it.
  const units: string[][] = [[C1], ["/cast 21", "/cast 22"], [C3], [C4]];

  it.fails(
    "emits every child exactly once per cycle, a Loop child staying contiguous (M1-05)",
    () => {
      for (let seed = 1; seed <= 25; seed += 1) {
        const steps = shown(
          compile(version(loop({ StepFunction: "Random" }, ...nestedChildren())), {
            random: seeded(seed),
          }),
        );
        expect(steps, `seed ${seed}`).toHaveLength(5);
        const seen: string[] = [];
        let cursor = 0;
        while (cursor < steps.length) {
          const unit = units.find((candidate) =>
            candidate.every((line, offset) => steps[cursor + offset] === line),
          );
          if (unit === undefined) {
            throw new Error(`seed ${seed}: step ${cursor + 1} (${steps[cursor]}) starts no child`);
          }
          seen.push(unit.join("\n"));
          cursor += unit.length;
        }
        expect([...seen].sort(), `seed ${seed}`).toEqual(
          units.map((unit) => unit.join("\n")).sort(),
        );
      }
    },
  );

  it.fails(
    "repeats its order under the same injected RNG and never consults Math.random (M1-05)",
    () => {
      const spy = vi.spyOn(Math, "random");
      const shuffled = version(
        loop({ StepFunction: "Random" }, cast(1), cast(2), cast(3), cast(4)),
      );
      const first = shown(compile(shuffled, { random: seeded(7) }));
      const second = shown(compile(shuffled, { random: seeded(7) }));
      expect([...first].sort()).toEqual([C1, C2, C3, C4]);
      expect(second).toEqual(first);
      expect(spy).not.toHaveBeenCalled();
    },
  );

  it.fails("takes its order from the injected RNG (M1-05)", () => {
    const shuffled = version(loop({ StepFunction: "Random" }, cast(1), cast(2), cast(3), cast(4)));
    const orders = new Set<string>();
    for (let seed = 1; seed <= 40; seed += 1) {
      const steps = shown(compile(shuffled, { random: seeded(seed) }));
      expect([...steps].sort()).toEqual([C1, C2, C3, C4]);
      orders.add(steps.join(" | "));
    }
    // 24 orders exist; a shuffle that ignores the RNG produces one.
    expect(orders.size).toBeGreaterThan(1);
  });

  it.fails.each([
    { label: '"2"', repeat: "2" as string | number },
    { label: "3 as a number", repeat: 3 },
  ])(
    "emits a single shuffle for Random with Repeat $label and raises W_RANDOM_REPEAT (M1-05)",
    ({ repeat }) => {
      // Repetition 1 draws all four children; repetitions 2+ find the list empty.
      for (let seed = 1; seed <= 10; seed += 1) {
        const result = compileVersion(
          version(
            loop({ Repeat: repeat, StepFunction: "Random" }, cast(1), cast(2), cast(3), cast(4)),
          ),
          { random: seeded(seed) },
        );
        expect(result.stepCount, `seed ${seed}`).toBe(4);
        expect([...shown(result.steps)].sort(), `seed ${seed}`).toEqual([C1, C2, C3, C4]);
        const warning = only(findingsFor(result, "W_RANDOM_REPEAT"));
        expect(warning).toMatchObject({ severity: "warning", blockPath: "1" });
        expect(warning.message).toMatch(/\S/);
      }
    },
  );

  it.fails("raises no W_RANDOM_REPEAT for Random with Repeat 1 or no Repeat (M1-05)", () => {
    for (const config of [{ StepFunction: "Random" }, { Repeat: "1", StepFunction: "Random" }]) {
      const result = compileVersion(version(loop(config, cast(1), cast(2), cast(3), cast(4))), {
        random: seeded(3),
      });
      expect(result.stepCount).toBe(4);
      expect(findingsFor(result, "W_RANDOM_REPEAT")).toEqual([]);
    }
  });
});

describe("Repeat injection (Storage.lua processRepeats 2451-2480, Repeat branch 2626-2641)", () => {
  // A Repeat block becomes {Action, Interval = tonumber(Interval)} (2638);
  // Interval defaults to 2 (2632). Every Loop, the implicit outer one included,
  // flattens its expanded children (2547) and passes them to processRepeats,
  // which removes the Repeat entry and, with iv = Interval + 1 (2456) and
  // Start = the entry's index:
  //   count = ceil((#list - Start) / iv); count = ceil((#list + count - Start) / iv)
  //   insert at Start, then at Start + i·iv for i = 1..count
  //
  // One Repeat, then six Actions: #list = 6 after removal, Start = 1.
  //   Interval 1: iv 2, count ceil(5/2)=3 → ceil(8/2)=4: at 1, 3, 5, 7, 9  → 11 steps
  //   Interval 2: iv 3, count ceil(5/3)=2 → ceil(7/3)=3: at 1, 4, 7, 10    → 10 steps
  //   Interval 3: iv 4, count ceil(5/4)=2 → ceil(7/4)=2: at 1, 5, 9        →  9 steps
  //
  // The ticket's "Interval 3 injected at positions 1, 4, 7" holds for the
  // underlying list: the Repeat fires before Actions 1, 4 and 7 (the last one
  // past the end). In the compiled list those are positions 1, 5, 9. GSE 3.1.69
  // had no "+ 1" (Storage.lua@3.1.69:640); #1611 (2024-09-10) added it.
  const six = (): GseBlock[] => [cast(1), cast(2), cast(3), cast(4), cast(5), cast(6)];

  it.fails.each([
    {
      label: "1",
      interval: 1 as number | string | undefined,
      expected: [R, C1, R, C2, R, C3, R, C4, R, C5, C6],
      sources: ["1", "2", "1", "3", "1", "4", "1", "5", "1", "6", "7"],
    },
    {
      label: "2",
      interval: 2,
      expected: [R, C1, C2, R, C3, C4, R, C5, C6, R],
      sources: ["1", "2", "3", "1", "4", "5", "1", "6", "7", "1"],
    },
    {
      label: "absent (defaults to 2)",
      interval: undefined,
      expected: [R, C1, C2, R, C3, C4, R, C5, C6, R],
      sources: ["1", "2", "3", "1", "4", "5", "1", "6", "7", "1"],
    },
    {
      label: "3",
      interval: 3,
      expected: [R, C1, C2, C3, R, C4, C5, C6, R],
      sources: ["1", "2", "3", "4", "1", "5", "6", "7", "1"],
    },
    {
      label: '"3" as a string',
      interval: "3",
      expected: [R, C1, C2, C3, R, C4, C5, C6, R],
      sources: ["1", "2", "3", "4", "1", "5", "6", "7", "1"],
    },
  ])(
    "injects a Repeat with Interval $label ahead of six Actions (M1-05)",
    ({ interval, expected, sources }) => {
      const steps = compile(version(repeatBlock(R, interval), ...six()));
      expect(shown(steps)).toEqual(expected);
      expect(paths(steps)).toEqual(sources);
    },
  );

  it.fails("injects a parent Repeat into the steps of a child Loop (M1-05)", () => {
    // [Repeat(3), /cast 1, Loop{31 32 33 34}, /cast 4] flattens to
    // [R, 1, 31, 32, 33, 34, 4]; #list 6, iv 4, count ceil(5/4)=2 → ceil(7/4)=2:
    // at 1, 5, 9. Position 5 falls between the child Loop's second and third steps.
    const steps = compile(
      version(
        repeatBlock(R, 3),
        cast(1),
        loop({ StepFunction: "Sequential" }, cast(31), cast(32), cast(33), cast(34)),
        cast(4),
      ),
    );
    expect(shown(steps)).toEqual([R, C1, "/cast 31", "/cast 32", R, "/cast 33", "/cast 34", C4, R]);
    expect(paths(steps)).toEqual(["1", "2", "3.1", "3.2", "1", "3.3", "3.4", "4", "1"]);
  });

  it.fails("keeps a child Loop's Repeat out of its parent (M1-05)", () => {
    // Child Loop at 3: [R(2), 32, 33, 34] → #list 3, iv 3, count ceil(2/3)=1 →
    // ceil(3/3)=1: at 1, 4 → [R, 32, 33, R, 34]. The child returns that list
    // with no Repeat entry left, so the parent's processRepeats has nothing to
    // inject: /cast 1, 2, 4, 5 and 6 get no Repeat around them.
    const steps = compile(
      version(
        cast(1),
        cast(2),
        loop({ StepFunction: "Sequential" }, repeatBlock(R, 2), cast(32), cast(33), cast(34)),
        cast(4),
        cast(5),
        cast(6),
      ),
    );
    expect(shown(steps)).toEqual([C1, C2, R, "/cast 32", "/cast 33", R, "/cast 34", C4, C5, C6]);
    expect(paths(steps)).toEqual(["1", "2", "3.1", "3.2", "3.3", "3.1", "3.4", "4", "5", "6"]);
  });
});

describe("Pause expansion (Storage.lua 2548-2567)", () => {
  // Upstream: Clicks is used as given (2550). MS "GCD" or "~~GCD~~" gives
  // GetGCD()·1000 / clickRate (2552-2553), with GetGCD = 1.5 / (1 + haste/100)
  // (CharacterFunctions.lua:34-43). Any other MS reaches
  // `clicks = action.MS and action.MS and 1000` (2555), which is 1000 for every
  // MS, then ceil(1000 / clickRate) (2556). Only a count above 1 inserts click
  // steps (2559), and `for loop = 1, clicks` (2560) runs floor(clicks) times.
  //
  // Primary grading for a numeric MS follows the documented intent in
  // docs/GSE_FORMAT.md §2.4 and docs/MACRO_CONVENTIONS.md §3,
  // clicks = ceil(MS / clickRate): 2000 ms at 250 ms = 8 and at 100 ms = 20.
  // What GSE does today (4 and 10) is graded in the next describe, as a
  // divergence the simulator must expose. Everything else mirrors upstream
  // (conductor ruling on M1-05T): a fractional GCD count is floored, and a
  // count of 1 or less emits nothing (W_PAUSE_NOOP, graded further down).
  const around = (pause: GseBlock): Version => version(cast(1), pause, cast(3));

  it.fails.each([
    { label: "MS 2000 at 250 ms", pause: { MS: 2000 }, options: { clickRateMs: 250 }, count: 8 },
    { label: "MS 2000 at 100 ms", pause: { MS: 2000 }, options: { clickRateMs: 100 }, count: 20 },
    { label: "MS 2000 at the default 250 ms", pause: { MS: 2000 }, options: {}, count: 8 },
    { label: "Clicks 3 at 250 ms", pause: { Clicks: 3 }, options: { clickRateMs: 250 }, count: 3 },
    { label: "Clicks 3 at 100 ms", pause: { Clicks: 3 }, options: { clickRateMs: 100 }, count: 3 },
    {
      // 1.5 s · 1000 / 250 = 6
      label: 'MS "GCD" at 0% haste, 250 ms',
      pause: { MS: "GCD" },
      options: { clickRateMs: 250, hastePercent: 0 },
      count: 6,
    },
    {
      label: 'MS "~~GCD~~" at 0% haste, 250 ms',
      pause: { MS: "~~GCD~~" },
      options: { clickRateMs: 250, hastePercent: 0 },
      count: 6,
    },
    {
      // 1.5 s · 1000 / 100 = 15
      label: 'MS "GCD" at 0% haste, 100 ms',
      pause: { MS: "GCD" },
      options: { clickRateMs: 100, hastePercent: 0 },
      count: 15,
    },
    {
      // 1.5 / 1.2 = 1.25 s · 1000 / 250 = 5
      label: 'MS "GCD" at 20% haste, 250 ms',
      pause: { MS: "GCD" },
      options: { clickRateMs: 250, hastePercent: 20 },
      count: 5,
    },
    {
      // 1.5 / 1.5 = 1 s · 1000 / 250 = 4
      label: 'MS "GCD" at 50% haste, 250 ms',
      pause: { MS: "GCD" },
      options: { clickRateMs: 250, hastePercent: 50 },
      count: 4,
    },
    {
      // 1.5 / 1.25 = 1.2 s · 1000 / 250 = 4.8, floored to 4
      label: 'MS "GCD" at 25% haste, 250 ms (4.8, floored)',
      pause: { MS: "GCD" },
      options: { clickRateMs: 250, hastePercent: 25 },
      count: 4,
    },
    {
      // 1.5 / 1.2 = 1.25 s · 1000 / 100 = 12.5, floored to 12
      label: 'MS "GCD" at 20% haste, 100 ms (12.5, floored)',
      pause: { MS: "GCD" },
      options: { clickRateMs: 100, hastePercent: 20 },
      count: 12,
    },
  ])("expands a Pause of $label to $count click steps (M1-05)", ({ pause, options, count }) => {
    const steps = compile(around({ Type: "Pause", ...pause }), options);
    expect(shown(steps)).toEqual([C1, ...clicks(count), C3]);
    expect(steps[0]?.sources).toEqual(["1"]);
    expect(steps[count + 1]?.sources).toEqual(["3"]);
  });
});

describe("Pause: exposing upstream's MS divergence (Storage.lua 2555-2556)", () => {
  // The simulator emits ceil(MS / clickRate) but reports, per Pause block, what
  // GSE emits today (numeric MS → ceil(1000 / clickRate)) and raises W_PAUSE_MS
  // with a fix pointing at Clicks (docs/MACRO_CONVENTIONS.md §3-§4), so the UI
  // can show the player both numbers.
  const around = (pause: GseBlock): Version => version(cast(1), pause, cast(3));

  it.fails.each([
    { label: "MS 2000 at 250 ms", clickRateMs: 250, ms: 2000, clicks: 8, upstreamClicks: 4 },
    { label: "MS 2000 at 100 ms", clickRateMs: 100, ms: 2000, clicks: 20, upstreamClicks: 10 },
  ])(
    "reports $label as $clicks clicks here, $upstreamClicks in GSE today, with W_PAUSE_MS (M1-05)",
    ({ clickRateMs, ms, clicks: expected, upstreamClicks }) => {
      const result = compileVersion(around({ Type: "Pause", MS: ms }), { clickRateMs });
      expect(result.pauses).toEqual([{ blockPath: "2", clicks: expected, upstreamClicks }]);
      const warning = only(findingsFor(result, "W_PAUSE_MS"));
      expect(warning).toMatchObject({ ruleId: "W_PAUSE_MS", severity: "warning", blockPath: "2" });
      expect(warning.message).toMatch(/\S/);
      expect(warning.fix).toContain("Clicks");
    },
  );

  it.fails("reports no divergence and no W_PAUSE_MS for a Pause in Clicks (M1-05)", () => {
    const result = compileVersion(around({ Type: "Pause", Clicks: 3 }), { clickRateMs: 100 });
    expect(result.pauses).toEqual([{ blockPath: "2", clicks: 3, upstreamClicks: 3 }]);
    expect(findingsFor(result, "W_PAUSE_MS")).toEqual([]);
  });

  it.fails("reports the same click count upstream for a GCD Pause (M1-05)", () => {
    // GCD takes the 2552-2553 path, which reads the real GCD; no 1000 ms quirk.
    const result = compileVersion(around({ Type: "Pause", MS: "GCD" }), {
      clickRateMs: 250,
      hastePercent: 0,
    });
    expect(result.pauses).toEqual([{ blockPath: "2", clicks: 6, upstreamClicks: 6 }]);
  });

  it.fails("floors a fractional GCD count here and upstream alike (M1-05)", () => {
    // 25% haste at 250 ms: 1.2 s · 1000 / 250 = 4.8 → 4 on both sides.
    const result = compileVersion(around({ Type: "Pause", MS: "GCD" }), {
      clickRateMs: 250,
      hastePercent: 25,
    });
    expect(result.pauses).toEqual([{ blockPath: "2", clicks: 4, upstreamClicks: 4 }]);
  });
});

describe("Pause that expands to one click (Storage.lua:2559)", () => {
  // Upstream inserts click steps only when the count is above 1 (2559), so a
  // one-click Pause compiles to nothing. The simulator mirrors that (conductor
  // ruling on M1-05T) and raises W_PAUSE_NOOP so the player sees it is inert.
  //   Clicks 1:           count 1 → nothing here; nothing upstream
  //   MS 200 at 250 ms:   ceil(200 / 250) = 1 → nothing here; upstream reads
  //                       the MS as 1000 ms, ceil(1000 / 250) = 4 clicks
  const around = (pause: GseBlock): Version => version(cast(1), pause, cast(3));

  it.fails.each([
    {
      label: "Clicks 1",
      pause: { Clicks: 1 } as { Clicks?: number; MS?: number },
      upstreamClicks: 0,
    },
    { label: "MS 200 at 250 ms", pause: { MS: 200 }, upstreamClicks: 4 },
  ])(
    "emits no steps for a Pause of $label and raises W_PAUSE_NOOP (M1-05)",
    ({ pause, upstreamClicks }) => {
      const result = compileVersion(around({ Type: "Pause", ...pause }), { clickRateMs: 250 });
      expect(shown(result.steps)).toEqual([C1, C3]);
      expect(result.stepCount).toBe(2);
      expect(result.pauses).toEqual([{ blockPath: "2", clicks: 0, upstreamClicks }]);
      const warning = only(findingsFor(result, "W_PAUSE_NOOP"));
      expect(warning).toMatchObject({ severity: "warning", blockPath: "2" });
      expect(warning.message).toMatch(/\S/);
    },
  );

  it.fails("raises no W_PAUSE_NOOP for a Pause of 2 clicks (M1-05)", () => {
    const result = compileVersion(around({ Type: "Pause", Clicks: 2 }), { clickRateMs: 250 });
    expect(shown(result.steps)).toEqual([C1, CLICK, CLICK, C3]);
    expect(findingsFor(result, "W_PAUSE_NOOP")).toEqual([]);
  });

  // Inside a Loop the one-click Pause still returns a list, only an empty one
  // (2549, 2559), and that list is added as a child (2492). So it keeps its
  // slot in the walk and flattens to nothing (2547). Children [/cast 1, Pause, /cast 3], n = 3:
  //   Priority         1 | 1 2 | 1 2 3  → /cast 1 | /cast 1 · | /cast 1 · /cast 3  → 4 steps
  //   ReversePriority  1 | 2 1 | 3 2 1  → /cast 1 | · /cast 1 | /cast 3 · /cast 1  → 4 steps
  it.fails.each([
    {
      stepFunction: "Priority",
      expected: [C1, C1, C1, C3],
      sources: ["1.1", "1.1", "1.1", "1.3"],
    },
    {
      stepFunction: "ReversePriority",
      expected: [C1, C1, C3, C1],
      sources: ["1.1", "1.1", "1.3", "1.1"],
    },
  ])(
    "keeps a one-click Pause's slot in a $stepFunction walk, expanding to nothing (M1-05)",
    ({ stepFunction, expected, sources }) => {
      const result = compileVersion(
        version(
          loop({ StepFunction: stepFunction }, cast(1), { Type: "Pause", Clicks: 1 }, cast(3)),
        ),
      );
      expect(result.stepCount).toBe(4);
      expect(shown(result.steps)).toEqual(expected);
      expect(paths(result.steps)).toEqual(sources);
      const warning = only(findingsFor(result, "W_PAUSE_NOOP"));
      expect(warning).toMatchObject({ severity: "warning", blockPath: "1.2" });
    },
  );

  it.fails("keeps a one-click Pause's slot in a Random walk, expanding to nothing (M1-05)", () => {
    // The empty slot is drawn like any other child, so each order is /cast 1 and /cast 3 once.
    for (let seed = 1; seed <= 10; seed += 1) {
      const result = compileVersion(
        version(loop({ StepFunction: "Random" }, cast(1), { Type: "Pause", Clicks: 1 }, cast(3))),
        { random: seeded(seed) },
      );
      expect([...shown(result.steps)].sort(), `seed ${seed}`).toEqual([C1, C3]);
      expect(only(findingsFor(result, "W_PAUSE_NOOP")).blockPath).toBe("1.2");
    }
  });

  it.fails(
    "makes Pause{MS=200} at 250 ms a zero-click Priority slot by the primary rule (M1-05)",
    () => {
      // Primary rule: ceil(200 / 250) = 1, so the slot expands to nothing:
      //   1 | 1 2 | 1 2 3 → /cast 1 | /cast 1 · | /cast 1 · /cast 3 = 4 steps.
      // Upstream reads the MS as 1000 ms, which is 4 clicks each time the slot
      // comes up (1 + 5 + 6 = 12 steps). That count shows in pauses[], not in steps.
      const result = compileVersion(
        version(loop({ StepFunction: "Priority" }, cast(1), { Type: "Pause", MS: 200 }, cast(3))),
        { clickRateMs: 250 },
      );
      expect(shown(result.steps)).toEqual([C1, C1, C1, C3]);
      expect(paths(result.steps)).toEqual(["1.1", "1.1", "1.1", "1.3"]);
      expect(result.pauses).toEqual([{ blockPath: "1.2", clicks: 0, upstreamClicks: 4 }]);
      expect(only(findingsFor(result, "W_PAUSE_NOOP")).blockPath).toBe("1.2");
    },
  );
});

describe("Pause click counts between 1 and 2 (Storage.lua:2559-2560)", () => {
  // GSE tests the unfloored count (`clicks > 1`, 2559) and then runs
  // `for loop = 1, clicks` (2560), which loops floor(clicks) times. So a count of
  // 1.5 emits 1 click with no W_PAUSE_NOOP, while exactly 1 emits nothing and warns.
  //   MS "GCD" at 0% haste, 1000 ms:  1.5 s · 1000 / 1000 = 1.5 → 1 click
  //   Clicks 1.5:                     1.5 → 1 click
  //   Clicks 1:                       1 is not above 1 → 0 clicks, W_PAUSE_NOOP
  const around = (pause: GseBlock): Version => version(cast(1), pause, cast(3));

  it.fails.each<{
    label: string;
    pause: GseBlock;
    options: CompileOptions;
    count: number;
    noopPaths: string[];
  }>([
    {
      label: 'MS "GCD" at 0% haste and 1000 ms',
      pause: { Type: "Pause", MS: "GCD" },
      options: { clickRateMs: 1000, hastePercent: 0 },
      count: 1,
      noopPaths: [],
    },
    {
      label: "Clicks 1.5",
      pause: { Type: "Pause", Clicks: 1.5 },
      options: { clickRateMs: 250 },
      count: 1,
      noopPaths: [],
    },
    {
      label: "Clicks 1",
      pause: { Type: "Pause", Clicks: 1 },
      options: { clickRateMs: 250 },
      count: 0,
      noopPaths: ["2"],
    },
  ])(
    "emits $count click steps for a Pause of $label (M1-05)",
    ({ pause, options, count, noopPaths }) => {
      const result = compileVersion(around(pause), options);
      expect(shown(result.steps)).toEqual([C1, ...clicks(count), C3]);
      expect(result.pauses).toEqual([{ blockPath: "2", clicks: count, upstreamClicks: count }]);
      expect(findingsFor(result, "W_PAUSE_NOOP").map((finding) => finding.blockPath)).toEqual(
        noopPaths,
      );
    },
  );
});

describe("nested Loop expansion (Storage.lua 2489-2492, 2547; StringFunctions.lua:655)", () => {
  // A child's compiled result is inserted as ONE element of its parent's list
  // (2492); the step function runs over those elements; the result is
  // flattened afterwards (2547). GSE 3.1.69 spliced a child's steps into the
  // parent's list instead (Storage.lua@3.1.69:675-676); #1416 (2024-06-18)
  // changed that.

  it.fails("expands a Priority Loop inside a Sequential Loop, both repeated (M1-05)", () => {
    // Inner Loop 2.2, Priority over [221, 222] × Repeat 2:
    //   221 | 221 222 || 221 | 221 222                 → 6 steps
    // Loop 2, Sequential over [21, <inner>] × Repeat 2:
    //   21, <6>, 21, <6>                                 → 14 steps
    // Actions: /cast 1, <14>, /cast 3                     → 16 steps
    const steps = compile(
      version(
        cast(1),
        loop(
          { Repeat: "2", StepFunction: "Sequential" },
          cast(21),
          loop({ Repeat: "2", StepFunction: "Priority" }, cast(221), cast(222)),
        ),
        cast(3),
      ),
    );
    const A = "/cast 21";
    const B = "/cast 221";
    const D = "/cast 222";
    expect(shown(steps)).toEqual([C1, A, B, B, D, B, B, D, A, B, B, D, B, B, D, C3]);
    expect(paths(steps)).toEqual([
      "1",
      "2.1",
      "2.2.1",
      "2.2.1",
      "2.2.2",
      "2.2.1",
      "2.2.1",
      "2.2.2",
      "2.1",
      "2.2.1",
      "2.2.1",
      "2.2.2",
      "2.2.1",
      "2.2.1",
      "2.2.2",
      "3",
    ]);
  });

  it.fails("treats a nested Loop as one child of its parent's Priority walk (M1-05)", () => {
    // Priority over three children [1, Loop{21 22}, 3]:
    //   1 | 1 <21 22> | 1 <21 22> 3                       → 8 steps
    // (Splicing, as 3.1.69 did, would walk four children: 10 steps.)
    const steps = compile(
      version(
        loop(
          { StepFunction: "Priority" },
          cast(1),
          loop({ StepFunction: "Sequential" }, cast(21), cast(22)),
          cast(3),
        ),
      ),
    );
    expect(shown(steps)).toEqual([C1, C1, "/cast 21", "/cast 22", C1, "/cast 21", "/cast 22", C3]);
    expect(paths(steps)).toEqual(["1.1", "1.1", "1.2.1", "1.2.2", "1.1", "1.2.1", "1.2.2", "1.3"]);
  });
});

describe("If blocks, reported statically (Storage.lua 2569-2622)", () => {
  // Upstream runs `Variable` (leading "=" stripped) at compile time and
  // compiles branch [1] when it is truthy, else [2], else nothing; child paths
  // are "<path>.1.<n>" or "<path>.2.<n>" (2605, 2609, 2617). The simulator
  // cannot run a variable: `steps` follows the branch the caller assumes in
  // `ifBranches`, and `ifBlocks` always reports both branches. A path with no
  // entry follows the false branch: GSE treats a variable that fails to
  // evaluate as false (val starts false, 2569-2605), and the simulator cannot
  // evaluate Lua (conductor ruling on M1-05T).
  const variable = "=GSE.V.UsePetRotation()";
  const withIf = (): Version =>
    version(
      cast(1),
      { Type: "If", Variable: variable, 1: [cast(211), cast(212)], 2: [cast(221)] },
      cast(3),
    );

  it.fails("follows branch [1] when the caller assumes the variable is true (M1-05)", () => {
    const steps = compile(withIf(), { ifBranches: { "2": true } });
    expect(shown(steps)).toEqual([C1, "/cast 211", "/cast 212", C3]);
    expect(paths(steps)).toEqual(["1", "2.1.1", "2.1.2", "3"]);
  });

  it.fails("follows branch [2] when the caller assumes the variable is false (M1-05)", () => {
    const steps = compile(withIf(), { ifBranches: { "2": false } });
    expect(shown(steps)).toEqual([C1, "/cast 221", C3]);
    expect(paths(steps)).toEqual(["1", "2.2.1", "3"]);
  });

  it.fails.each([{ assumed: true }, { assumed: false }])(
    "reports both branches whichever branch is assumed ($assumed) (M1-05)",
    ({ assumed }) => {
      const result = compileVersion(withIf(), { ifBranches: { "2": assumed } });
      const report = only(result.ifBlocks);
      expect(report).toMatchObject({ blockPath: "2", variable });
      expect(shown(report.whenTrue)).toEqual(["/cast 211", "/cast 212"]);
      expect(paths(report.whenTrue)).toEqual(["2.1.1", "2.1.2"]);
      expect(shown(report.whenFalse)).toEqual(["/cast 221"]);
      expect(paths(report.whenFalse)).toEqual(["2.2.1"]);
    },
  );

  it.fails(
    "compiles nothing for an If with no [2] assumed false, and reports an empty false branch (M1-05)",
    () => {
      const noElse = version(cast(1), { Type: "If", Variable: variable, 1: [cast(211)] }, cast(3));
      const result = compileVersion(noElse, { ifBranches: { "2": false } });
      expect(shown(result.steps)).toEqual([C1, C3]);
      const report = only(result.ifBlocks);
      expect(shown(report.whenTrue)).toEqual(["/cast 211"]);
      expect(report.whenFalse).toEqual([]);
    },
  );

  it.fails.each<{ label: string; options: CompileOptions | undefined }>([
    { label: "no options", options: undefined },
    { label: "an empty ifBranches", options: { ifBranches: {} } },
    { label: "an entry for another path only", options: { ifBranches: { "9": true } } },
  ])(
    "follows branch [2] for an If with $label, and still reports both branches (M1-05)",
    ({ options }) => {
      const result = compileVersion(withIf(), options);
      expect(shown(result.steps)).toEqual([C1, "/cast 221", C3]);
      expect(paths(result.steps)).toEqual(["1", "2.2.1", "3"]);
      const report = only(result.ifBlocks);
      expect(shown(report.whenTrue)).toEqual(["/cast 211", "/cast 212"]);
      expect(shown(report.whenFalse)).toEqual(["/cast 221"]);
      expect(compile(withIf(), options)).toEqual(result.steps);
    },
  );

  it.fails("compiles nothing for an If with no [2] and no ifBranches entry (M1-05)", () => {
    const noElse = version(cast(1), { Type: "If", Variable: variable, 1: [cast(211)] }, cast(3));
    expect(shown(compile(noElse))).toEqual([C1, C3]);
  });

  it.fails("takes branch [1] only for an explicit true entry at the If's path (M1-05)", () => {
    expect(shown(compile(withIf()))).toEqual([C1, "/cast 221", C3]);
    expect(shown(compile(withIf(), { ifBranches: { "2": true } }))).toEqual([
      C1,
      "/cast 211",
      "/cast 212",
      C3,
    ]);
  });
});

describe("Embed blocks (Storage.lua 2642-2651)", () => {
  // Upstream inlines GSE.CompileTemplate of the named sequence's active version
  // (2647): its own implicit outer Loop, compiled, as one child. The simulator
  // resolves the name through `resolveEmbed` and refuses an unresolved name
  // with EmbedNotFoundError, where upstream silently compiles nothing.
  //
  // "Opener" = Actions [Loop{Priority, /cast 91, /cast 92}] compiles to
  //   91 | 91 92
  // so [/cast 1, Embed "Opener", /cast 3] is /cast 1, 91, 91, 92, /cast 3.
  const opener: Version = version(loop({ StepFunction: "Priority" }, cast(91), cast(92)));

  it.fails("inlines the compiled version the lookup returns (M1-05)", () => {
    const resolveEmbed = vi.fn((name: string) => (name === "Opener" ? opener : undefined));
    const steps = compile(version(cast(1), { Type: "Embed", Sequence: "Opener" }, cast(3)), {
      resolveEmbed,
    });
    expect(shown(steps)).toEqual([C1, "/cast 91", "/cast 91", "/cast 92", C3]);
    expect(resolveEmbed).toHaveBeenCalledWith("Opener");
  });

  it.fails("throws EmbedNotFoundError naming the sequence when the lookup misses (M1-05)", () => {
    const run = () =>
      compile(version(cast(1), { Type: "Embed", Sequence: "Missing" }, cast(3)), {
        resolveEmbed: () => undefined,
      });
    expect(run).toThrow(EmbedNotFoundError);
    let caught: unknown;
    try {
      run();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(EmbedNotFoundError);
    expect(caught).toMatchObject({ sequence: "Missing", blockPath: "2" });
    expect((caught as Error).message).toContain("Missing");
  });

  it.fails("throws EmbedNotFoundError when no lookup is supplied at all (M1-05)", () => {
    const run = () => compile(version({ Type: "Embed", Sequence: "Opener" }));
    expect(run).toThrow(EmbedNotFoundError);
  });
});

describe("unknown vocabulary (docs/IMPLEMENTATION_PLAN.md §6; MACRO_CONVENTIONS.md §4)", () => {
  // processAction has no branch for an unknown Type and returns nothing; a nil
  // child is never added to its parent's list (2492), so it takes no slot. An
  // unknown StepFunction on a Loop falls through to the Sequential branch
  // (2540-2543). Both are kept verbatim in the model.

  it.fails(
    "compiles nothing for an unknown block Type, warns, and leaves the model untouched (M1-05)",
    () => {
      const model = version(cast(1), { Type: "Countdown", Seconds: 3 }, cast(3));
      const before = structuredClone(model);
      const result = compileVersion(model);
      expect(shown(result.steps)).toEqual([C1, C3]);
      expect(paths(result.steps)).toEqual(["1", "3"]);
      const warning = only(findingsFor(result, "W_UNKNOWN_BLOCK_TYPE"));
      expect(warning).toMatchObject({ severity: "warning", blockPath: "2" });
      expect(model).toEqual(before);
    },
  );

  it.fails("gives an unknown block no slot in a Priority walk (M1-05)", () => {
    // Children [1, Countdown, 3] leave n = 2:  1 | 1 3
    const result = compileVersion(
      version(loop({ StepFunction: "Priority" }, cast(1), { Type: "Countdown" }, cast(3))),
    );
    expect(shown(result.steps)).toEqual([C1, C1, C3]);
    expect(paths(result.steps)).toEqual(["1.1", "1.1", "1.3"]);
    expect(only(findingsFor(result, "W_UNKNOWN_BLOCK_TYPE")).blockPath).toBe("1.2");
  });

  it.fails("raises no W_UNKNOWN_BLOCK_TYPE for the six known block types (M1-05)", () => {
    const result = compileVersion(
      version(
        cast(1),
        repeatBlock(R, 2),
        { Type: "Pause", Clicks: 2 },
        loop({}, cast(4)),
        { Type: "If", Variable: "=GSE.V.UsePetRotation()", 1: [cast(5)] },
        { Type: "Embed", Sequence: "Opener" },
      ),
      { ifBranches: { "5": true }, resolveEmbed: () => version(cast(6)) },
    );
    expect(result.stepCount).toBeGreaterThan(0);
    expect(findingsFor(result, "W_UNKNOWN_BLOCK_TYPE")).toEqual([]);
  });

  it.fails(
    "compiles an unknown StepFunction as Sequential, warns, and keeps it verbatim (M1-05)",
    () => {
      const model = version(
        loop({ Repeat: "2", StepFunction: "Weighted" }, cast(1), cast(2), cast(3)),
      );
      const before = structuredClone(model);
      const result = compileVersion(model);
      expect(shown(result.steps)).toEqual([C1, C2, C3, C1, C2, C3]);
      const warning = only(findingsFor(result, "W_UNKNOWN_STEP_FUNCTION"));
      expect(warning).toMatchObject({ severity: "warning", blockPath: "1" });
      expect(model).toEqual(before);
    },
  );

  it.fails.each(["Sequential", "Priority", "ReversePriority", "Random"])(
    "raises no W_UNKNOWN_STEP_FUNCTION for %s (M1-05)",
    (stepFunction) => {
      const result = compileVersion(
        version(loop({ StepFunction: stepFunction }, cast(1), cast(2), cast(3))),
        { random: seeded(1) },
      );
      expect(result.stepCount).toBeGreaterThan(0);
      expect(findingsFor(result, "W_UNKNOWN_STEP_FUNCTION")).toEqual([]);
    },
  );
});

describe("Disabled blocks (Storage.lua:2483-2485)", () => {
  // processAction returns nothing for a block with Disabled set, before it
  // looks at the Type. A nil child is never added to its parent's list (2492),
  // so a disabled block gets no step and no slot, and its children go with it.
  // No finding is required.
  const disabledCast = (id: number): GseBlock => ({
    Type: "Action",
    type: "macro",
    macro: `/cast ${id}`,
    Disabled: true,
  });

  it.fails("skips a disabled Action in a Sequential list: A C (M1-05)", () => {
    const steps = compile(version(cast(1), disabledCast(2), cast(3)));
    expect(shown(steps)).toEqual([C1, C3]);
    expect(paths(steps)).toEqual(["1", "3"]);
  });

  it.fails("gives a disabled Action no slot in a Priority walk: A | A C (M1-05)", () => {
    // Children [1, <disabled>, 3] leave n = 2:  1 | 1 3
    const steps = compile(
      version(loop({ StepFunction: "Priority" }, cast(1), disabledCast(2), cast(3))),
    );
    expect(shown(steps)).toEqual([C1, C1, C3]);
    expect(paths(steps)).toEqual(["1.1", "1.1", "1.3"]);
  });

  it.fails("gives a disabled Loop child no slot in a Priority walk (M1-05)", () => {
    // Children [1, <disabled Loop{21 22}>, 3] leave n = 2:  1 | 1 3
    const disabledLoop: GseBlock = {
      ...loop({ StepFunction: "Sequential" }, cast(21), cast(22)),
      Disabled: true,
    };
    const steps = compile(
      version(loop({ StepFunction: "Priority" }, cast(1), disabledLoop, cast(3))),
    );
    expect(shown(steps)).toEqual([C1, C1, C3]);
    expect(paths(steps)).toEqual(["1.1", "1.1", "1.3"]);
  });

  it.fails(
    "skips a disabled Loop and a disabled If entirely, children and both branches included (M1-05)",
    () => {
      const disabledLoop: GseBlock = {
        ...loop({ Repeat: "2" }, cast(21), cast(22)),
        Disabled: true,
      };
      const disabledIf: GseBlock = {
        Type: "If",
        Variable: "=GSE.V.UsePetRotation()",
        Disabled: true,
        1: [cast(31)],
        2: [cast(32)],
      };
      const model = version(cast(1), disabledLoop, disabledIf, cast(4));
      for (const options of [{}, { ifBranches: { "3": true } }, { ifBranches: { "3": false } }]) {
        const steps = compile(model, options);
        expect(shown(steps)).toEqual([C1, C4]);
        expect(paths(steps)).toEqual(["1", "4"]);
      }
    },
  );
});

describe("block character lengths (Storage.lua macro branch → GSE.CompileMacroText 3230)", () => {
  // A macro body whose first character is "/" is compiled line by line:
  // comment lines (^%s*--) become empty (3266), empty lines are dropped, the
  // rest are joined with "\n". That joined text is what WoW's 255-character
  // limit counts. None of these lines carries a spell reference, so no id or
  // name translation can change their length.
  const body = (...parts: [string, number][]): string =>
    parts.flatMap(([line, times]) => Array.from({ length: times }, () => line)).join("\n");

  it.fails.each([
    // "/startattack" is 12 characters.
    { label: "one line", text: "/startattack", authored: 12, expected: 12 },
    // 10 × 18 + 5 × 12 = 240 characters, 14 newlines.
    {
      label: "254 characters",
      text: body(["/cancelqueuedspell", 10], ["/startattack", 5]),
      authored: 254,
      expected: 254,
    },
    // 8 × 18 + 8 × 12 = 240 characters, 15 newlines.
    {
      label: "255 characters",
      text: body(["/cancelqueuedspell", 8], ["/startattack", 8]),
      authored: 255,
      expected: 255,
    },
    // 6 × 18 + 11 × 12 = 240 characters, 16 newlines.
    {
      label: "256 characters",
      text: body(["/cancelqueuedspell", 6], ["/startattack", 11]),
      authored: 256,
      expected: 256,
    },
  ])("measures a block of $label as $expected (M1-05)", ({ text, authored, expected }) => {
    expect(text).toHaveLength(authored);
    const result = compileVersion(version(macro(text)));
    expect(result.blockLengths["1"]).toBe(expected);
  });

  it.fails("measures the compiled text, without comment or empty lines (M1-05)", () => {
    // "/startattack\n-- burst window\n\n/petattack" (40 authored) compiles to
    // "/startattack\n/petattack": 12 + 1 + 10 = 23.
    const text = "/startattack\n-- burst window\n\n/petattack";
    expect(text).toHaveLength(40);
    const result = compileVersion(version(macro(text)));
    expect(result.blockLengths["1"]).toBe(23);
    expect(result.steps[0]?.lines).toEqual(["/startattack", "/petattack"]);
  });

  it.fails("keys lengths by dotted path for Repeat blocks and Loop children (M1-05)", () => {
    const result = compileVersion(
      version(repeatBlock("/startattack", 2), loop({}, macro("/petattack"), macro("/stopattack"))),
    );
    expect(result.blockLengths).toMatchObject({ "1": 12, "2.1": 10, "2.2": 11 });
  });
});

describe("E_STEPS_255 (docs/MACRO_CONVENTIONS.md §3-§4)", () => {
  // 5 children × Repeat 50 + 4 Actions = 254; × 51 = 255; × 51 + 1 Action = 256.
  const five = (): GseBlock[] => [cast(1), cast(2), cast(3), cast(4), cast(5)];

  it.fails.each([
    {
      steps: 254,
      actions: (): GseBlock[] => [
        loop({ Repeat: "50" }, ...five()),
        cast(6),
        cast(7),
        cast(8),
        cast(9),
      ],
      severities: [] as string[],
    },
    {
      steps: 255,
      actions: (): GseBlock[] => [loop({ Repeat: "51" }, ...five())],
      severities: [],
    },
    {
      steps: 256,
      actions: (): GseBlock[] => [loop({ Repeat: "51" }, ...five()), cast(6)],
      severities: ["error"],
    },
  ])(
    "reports E_STEPS_255 at $steps steps only above 255 (M1-05)",
    ({ steps, actions, severities }) => {
      const result = compileVersion(version(...actions()));
      expect(result.stepCount).toBe(steps);
      expect(result.steps).toHaveLength(steps);
      expect(findingsFor(result, "E_STEPS_255").map((finding) => finding.severity)).toEqual(
        severities,
      );
    },
  );

  it.fails.each<{ label: string; options: CompileOptions; blockPath: string | undefined }>([
    { label: "versionKey 3", options: { versionKey: 3 }, blockPath: "3" },
    { label: "no versionKey", options: {}, blockPath: undefined },
  ])(
    "gives the version-level E_STEPS_255 the version's path with $label (M1-05)",
    ({ options, blockPath }) => {
      // 5 × 51 + 1 = 256 steps. A version-level finding carries String(versionKey)
      // when one is given and no blockPath otherwise (conductor ruling on M1-05T).
      const result = compileVersion(version(loop({ Repeat: "51" }, ...five()), cast(6)), options);
      expect(result.stepCount).toBe(256);
      const error = only(findingsFor(result, "E_STEPS_255"));
      expect(error.severity).toBe("error");
      expect(error.blockPath).toBe(blockPath);
    },
  );
});

describe("the maintainer's worked example (GitHub discussion #1466)", () => {
  // TimothyLuke, 2024-06-24, answering a user on GSE 3.1.69: "a priority macro
  // of 4 steps has 10 resulting steps. You add a pause of 4 clicks in there at
  // step 2 that becomes 38 steps. Repeat that loop 2 times and you are at 76
  // steps of the 255 with just 5 blocks."
  //
  // Read as Loop{Priority} over five blocks [A, Pause{Clicks=4}, B, C, D]:
  //   942d137 (a Pause is one child, 2492; flattened after the walk, 2547):
  //     walk over n = 5: 1 | 1 2 | 1 2 3 | 1 2 3 4 | 1 2 3 4 5 = 15 entries
  //     child 2 (the Pause) appears 4 times, 4 clicks each
  //     15 - 4 + 4·4 = 27 steps
  //   3.1.69 (a Pause's clicks spliced into the child list, @3.1.69:675-676):
  //     children [A, click×4, B, C, D], n = 8: 8·9/2 = 36 steps
  // Read as four blocks with the Pause replacing step 2, [A, Pause, C, D]:
  //   942d137: 10 entries, child 2 appears 3 times: 10 - 3 + 3·4 = 19 steps
  //
  // No reading of either source gives 38. Conductor ruling on M1-05T: grade
  // current GSE, where the Pause is one child of the walk
  // (Storage.lua:2492@942d137). The 38 described 3.1.69-era behaviour.
  //
  // Five blocks, [/cast 1, Pause{Clicks=4}, /cast 2, /cast 3, /cast 4]:
  //   1           → /cast 1                                          1
  //   1 2         → /cast 1, click×4                                 5
  //   1 2 3       → /cast 1, click×4, /cast 2                        6
  //   1 2 3 4     → /cast 1, click×4, /cast 2, /cast 3               7
  //   1 2 3 4 5   → /cast 1, click×4, /cast 2, /cast 3, /cast 4      8
  //                                                          total  27
  // Four blocks, the Pause replacing step 2, [/cast 1, Pause{Clicks=4}, /cast 3, /cast 4]:
  //   1 | 1 2 | 1 2 3 | 1 2 3 4   → 1 + 5 + 6 + 7                   = 19
  it.fails("compiles Priority over [A, Pause{Clicks=4}, B, C, D] to 27 steps (M1-05)", () => {
    const result = compileVersion(
      version(
        loop(
          { StepFunction: "Priority" },
          cast(1),
          { Type: "Pause", Clicks: 4 },
          cast(2),
          cast(3),
          cast(4),
        ),
      ),
    );
    expect(result.stepCount).toBe(27);
    // prettier-ignore
    expect(shown(result.steps)).toEqual([
      C1,
      C1, ...clicks(4),
      C1, ...clicks(4), C2,
      C1, ...clicks(4), C2, C3,
      C1, ...clicks(4), C2, C3, C4,
    ]);
  });

  it.fails("compiles Priority over [A, Pause{Clicks=4}, C, D] to 19 steps (M1-05)", () => {
    const result = compileVersion(
      version(
        loop({ StepFunction: "Priority" }, cast(1), { Type: "Pause", Clicks: 4 }, cast(3), cast(4)),
      ),
    );
    expect(result.stepCount).toBe(19);
    // prettier-ignore
    expect(shown(result.steps)).toEqual([
      C1,
      C1, ...clicks(4),
      C1, ...clicks(4), C3,
      C1, ...clicks(4), C3, C4,
    ]);
  });
});
