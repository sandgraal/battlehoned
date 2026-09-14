/**
 * M1-06T — graders for the validator rule catalogue. Flipped by M1-06.
 *
 * Sources: `docs/MACRO_CONVENTIONS.md` §1–§4 (whitelists, limits, the rule
 * tables and the §4 finding shape); `docs/IMPLEMENTATION_PLAN.md` §5
 * (`ValidationReport`, `Finding`) and §6 (`validator/`); `docs/GSE_FORMAT.md`
 * §2 (model shapes) and §9 (the `path` of a decode finding); ADR-0011 as
 * amended (`__proto__` is the only reserved Collection member name). Where the
 * docs leave a detail open, `GSE/API/Storage.lua` at `942d137` settles it:
 * block paths are 1-based and dotted (`processAction` builds
 * `path .. "." .. idx`), an If block appends `.1` / `.2` for its branch before
 * the child index, and a Repeat with no `Interval` behaves as `Interval = 2`.
 *
 * How these graders are built:
 *
 * - The rule ids come from the §4 tables, parsed at test time. Each id gets one
 *   row: a minimal failing model and a passing control that differs from it in
 *   exactly the property the rule checks. A guard test fails if the doc lists
 *   an id this file has no case for.
 * - Models are small hand-built objects in the `docs/GSE_FORMAT.md` §2 shape.
 *   They make no wire-format claim; nothing here decodes or encodes a string.
 * - Game data is a tiny in-test context (`SPELLS`, `ITEMS`), never
 *   `@gse/wow-data`. The names are for the reader; only the listed facts
 *   matter to the graders.
 * - `compileVersion` is the package's own compiler unless a case injects a
 *   fake. `stepCount`, `blockLengths`, `E_STEPS_255`, `E_BLOCK_255` and the
 *   compiled side of `E_EMPTY_VERSION` are graded through a fake whose
 *   `CompileResult` is written out here. The report carries the fake's numbers
 *   as returned; nothing here redoes step math.
 * - `encode` is always injected (a fixed 100-character string unless a case
 *   needs a length), so these graders do not wait on M1-03.
 * - A finding that belongs to one version carries `versionKey`, and its
 *   `blockPath` stays inside that version; sequence-level findings have no
 *   `versionKey`. Decode findings passed in `ValidationContext.importFindings`
 *   come back unchanged, `path` included (§4, decided 2026-09-14).
 *
 * To activate: `it.fails(` → `it(`, and `it.fails.each(` → `it.each(`.
 */
import { describe, expect, it, vi } from "vitest";

import catalogueMarkdown from "../../../docs/MACRO_CONVENTIONS.md?raw";
import {
  compileVersion,
  ruleCatalogue,
  validate,
  type Collection,
  type CompiledStep,
  type CompileOptions,
  type CompileResult,
  type Finding,
  type FindingSeverity,
  type GseBlock,
  type GseObject,
  type GseObjectKind,
  type ItemFacts,
  type SchemaFinding,
  type Sequence,
  type SpellFacts,
  type ValidationContext,
  type ValidationReport,
  type ValidatorSeams,
  type Version,
} from "../src/index";

// ---------------------------------------------------------------------------
// The catalogue, read from docs/MACRO_CONVENTIONS.md §4
// ---------------------------------------------------------------------------

interface CatalogueEntry {
  id: string;
  severity: FindingSeverity;
}

/**
 * Every backticked `E_…` / `W_…` id in a table row of §4, with the severity of
 * the table it sits under ("Errors …" or "Warnings …"). An id named inside
 * another row's text (`W_OVER_DISCORD_NITRO`) is a rule of its own.
 */
function parseRuleCatalogue(markdown: string): CatalogueEntry[] {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith("## 4. Rule catalogue"));
  if (start < 0) {
    throw new Error("docs/MACRO_CONVENTIONS.md has no '## 4. Rule catalogue' section");
  }
  const entries: CatalogueEntry[] = [];
  let severity: FindingSeverity | undefined;
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("## ")) break;
    if (line.startsWith("Errors")) severity = "error";
    if (line.startsWith("Warnings")) severity = "warning";
    if (severity === undefined || !line.startsWith("|")) continue;
    for (const match of line.matchAll(/`([EW]_[A-Z0-9_]+)`/g)) {
      const id = match[1];
      if (id !== undefined && !entries.some((entry) => entry.id === id)) {
        entries.push({ id, severity });
      }
    }
  }
  return entries;
}

const CATALOGUE = parseRuleCatalogue(catalogueMarkdown);
const CATALOGUE_IDS = CATALOGUE.map((entry) => entry.id);

// ---------------------------------------------------------------------------
// In-test context: game data and template metadata as plain inputs
// ---------------------------------------------------------------------------

const SPELLS: ReadonlyMap<number, SpellFacts> = new Map<number, SpellFacts>([
  [133, { name: "Fireball", gcd: true }],
  [11366, { name: "Pyroblast", gcd: true }],
  [2120, { name: "Flamestrike", gcd: true }],
  [2139, { name: "Counterspell", gcd: false, tags: ["interrupt"] }],
  [190319, { name: "Combustion", gcd: false, tags: ["major-cooldown"] }],
  [108839, { name: "Ice Floes", gcd: false }],
  [31884, { name: "Avenging Wrath", gcd: false, tags: ["toggle"] }],
  [853, { name: "Hammer of Justice", gcd: true }],
  [
    35395,
    { name: "Crusader Strike", gcd: true, resource: { kind: "HolyPower", role: "generator" } },
  ],
  [
    85256,
    { name: "Templar's Verdict", gcd: true, resource: { kind: "HolyPower", role: "spender" } },
  ],
]);

const ITEMS: ReadonlyMap<number, ItemFacts> = new Map<number, ItemFacts>([
  [5512, { name: "Healthstone" }],
]);

const BASE_CONTEXT: ValidationContext = {
  gameVersion: "12.1.0",
  clickRateMs: 250,
  spells: SPELLS,
  items: ITEMS,
  source: "editor",
};

/** 100 characters: nowhere near an export-length threshold. */
const SHORT_EXPORT = `!GSE3!${"A".repeat(94)}`;

// ---------------------------------------------------------------------------
// Model builders — docs/GSE_FORMAT.md §2 shapes
// ---------------------------------------------------------------------------

const asBlock = (value: Record<string, unknown>): GseBlock => value as unknown as GseBlock;

const macro = (text: string): GseBlock => ({ Type: "Action", type: "macro", macro: text });

const pause = (fields: Record<string, unknown>): GseBlock => asBlock({ Type: "Pause", ...fields });

function repeatBlock(text: string, interval?: string | number): GseBlock {
  return asBlock({
    Type: "Repeat",
    type: "macro",
    macro: text,
    ...(interval === undefined ? {} : { Interval: interval }),
  });
}

/** A Loop whose integer keys `"1"`, `"2"`, … hold `children` in order; `config` adds e.g. `Repeat`. */
function loop(
  stepFunction: string,
  children: readonly GseBlock[],
  config: Record<string, unknown> = {},
): GseBlock {
  const block: Record<string, unknown> = { Type: "Loop", StepFunction: stepFunction, ...config };
  children.forEach((child, index) => {
    block[String(index + 1)] = child;
  });
  return asBlock(block);
}

function ifBlock(variable: string, whenTrue: GseBlock[], whenFalse?: GseBlock[]): GseBlock {
  return asBlock({
    Type: "If",
    Variable: variable,
    1: whenTrue,
    ...(whenFalse === undefined ? {} : { 2: whenFalse }),
  });
}

const casts = (count: number): GseBlock[] =>
  Array.from({ length: count }, () => macro("/cast 133"));

const BASE_META: Record<string, unknown> = {
  Name: "Grader",
  Author: "Fixture@Realm",
  SpecID: 63,
  Default: 1,
  GSEVersion: 3300,
  Dependencies: { Variables: [], Sequences: [], Macros: [] },
};

interface SequenceOptions {
  /** Merged over `BASE_META`; a key set to `undefined` is removed. */
  meta?: Record<string, unknown>;
  /** Extra keys on version 1. */
  version?: Record<string, unknown>;
  /** Replaces `Versions` outright. */
  versions?: Record<string, Version>;
}

function sequence(actions: GseBlock[], options: SequenceOptions = {}): Sequence {
  const merged: Record<string, unknown> = { ...BASE_META, ...options.meta };
  const metaData = Object.fromEntries(
    Object.entries(merged).filter(([, value]) => value !== undefined),
  );
  const versions = options.versions ?? {
    "1": { Label: "Default", ...options.version, Actions: actions },
  };
  return { MetaData: metaData, Versions: versions, WeakAuras: {} } as unknown as Sequence;
}

/** A `/click` stub macro plus the sequence it clicks (`docs/MACRO_CONVENTIONS.md` §5.2). */
function stubAndSequence(clickedBlock: GseBlock): Collection {
  return {
    Sequences: { SCG_FIRE: sequence([clickedBlock], { meta: { Name: "SCG_FIRE" } }) },
    Macros: {
      SCG_STUB: { name: "SCG_STUB", text: "/cast [mod:shift] 11366\n/click SCG_FIRE" },
    },
    ElementCount: 2,
  };
}

const MEMBER_RECORDS = ["Sequences", "Variables", "Macros"] as const;
type MemberRecord = (typeof MEMBER_RECORDS)[number];

/** One member of each kind, in the `docs/GSE_FORMAT.md` §2 and §4 shapes. */
const MEMBER_OF: Record<MemberRecord, (name: string) => unknown> = {
  Sequences: (name) => sequence([macro("/cast 133")], { meta: { Name: name } }),
  Variables: (name) => ({
    funct: "function()\n    return true\nend",
    name,
    objectType: "VARIABLE",
  }),
  Macros: (name) => ({ name, text: "/cast 133", objectType: "MACRO" }),
};

/**
 * A Collection with one member under `record`, named `name`, as an own
 * enumerable data property. `Object.defineProperty` makes a real `__proto__`
 * member; an object literal `{ __proto__: x }` would set the prototype instead
 * and never reach `E_RESERVED_NAME`.
 */
function collectionWithMember(record: MemberRecord, name: string): Collection {
  const members: Record<string, unknown> = {};
  Object.defineProperty(members, name, {
    value: MEMBER_OF[record](name),
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return { [record]: members, ElementCount: 1 } as unknown as Collection;
}

/** A decode finding as `parseWithFindings` / `decode()` report it: a §9 `path`, no `blockPath`. */
const PROTO_KEY_DROPPED: SchemaFinding = {
  ruleId: "W_PROTO_KEY_DROPPED",
  severity: "warning",
  path: "Versions.1.KeyPress.0.__proto__",
  message: "Dropped an own __proto__ key at Versions.1.KeyPress.0.__proto__ (ADR-0011).",
};

// ---------------------------------------------------------------------------
// Running the validator
// ---------------------------------------------------------------------------

interface Side {
  model: GseObject;
  context?: Partial<ValidationContext>;
  seams?: ValidatorSeams;
}

function run(side: Side): ValidationReport {
  return validate(
    side.model,
    { ...BASE_CONTEXT, ...side.context },
    { encode: () => SHORT_EXPORT, ...side.seams },
  );
}

const withBlock = (block: GseBlock, options?: SequenceOptions): Side => ({
  model: sequence([block], options),
});

const allFindings = (report: ValidationReport): Finding[] => [...report.errors, ...report.warnings];
const idsIn = (report: ValidationReport): string[] => allFindings(report).map((f) => f.ruleId);
const errorIds = (report: ValidationReport): string[] => report.errors.map((f) => f.ruleId);
const warningIds = (report: ValidationReport): string[] => report.warnings.map((f) => f.ruleId);

/**
 * Not `reported`: no `id` finding. `reported`: at least one, and every one sits
 * at `blockPath` inside version `versionKey`. How often a rule repeats for one
 * location is not graded.
 */
function expectFindingsAt(
  findings: readonly Finding[],
  id: string,
  reported: boolean,
  blockPath: string,
  versionKey: number,
): void {
  const hits = findings.filter((finding) => finding.ruleId === id);
  if (!reported) {
    expect(hits, `${id} is not reported`).toEqual([]);
    return;
  }
  expect(hits.length, `${id} is reported`).toBeGreaterThan(0);
  for (const hit of hits) {
    expect([hit.blockPath, hit.versionKey], `${id} location`).toEqual([blockPath, versionKey]);
  }
}

// Fake compiler and encoder output, written out rather than computed.

type CompileVersionSeam = NonNullable<ValidatorSeams["compileVersion"]>;
type EncodeSeam = NonNullable<ValidatorSeams["encode"]>;

/** `count` identical one-line `/cast 133` steps, all from block `"1"`. */
const stepsOfCount = (count: number): CompiledStep[] =>
  Array.from({ length: count }, (_, i) => ({ index: i + 1, lines: ["/cast 133"], sources: ["1"] }));

/**
 * What `compileVersion()` returns for version key 1 compiled to `count`
 * one-line `/cast 133` steps from block `"1"`, following the compiler's
 * contract (`src/compiler/index.ts`, `CompileResult`): `"/cast 133"` is 9
 * characters, and above 255 steps `findings` carries `E_STEPS_255` at
 * `String(versionKey)`. `overrides` replaces whole fields.
 */
function compiledSteps(count: number, overrides: Partial<CompileResult> = {}): CompileResult {
  return {
    steps: stepsOfCount(count),
    stepCount: count,
    blockLengths: count > 0 ? { "1": 9 } : {},
    findings:
      count > 255
        ? [
            {
              ruleId: "E_STEPS_255",
              severity: "error",
              blockPath: "1",
              message: `${count} compiled steps; GSE allows 255.`,
            },
          ]
        : [],
    pauses: [],
    ifBlocks: [],
    ...overrides,
  };
}

const compiledTo =
  (result: CompileResult): CompileVersionSeam =>
  () =>
    result;

const encodedTo =
  (length: number): EncodeSeam =>
  () =>
    `!GSE3!${"A".repeat(length - 6)}`;

// ---------------------------------------------------------------------------
// One minimal failing model and one passing control per rule id
// ---------------------------------------------------------------------------

interface RuleCase {
  fail: Side;
  /** The failing model with only the property the rule checks changed. */
  pass: Side;
  /**
   * The `blockPath` the finding must carry, for rules that belong to one block.
   * Every model here has one version, key 1, so such a finding also carries
   * `versionKey: 1` (§4 finding shape).
   */
  blockPath?: string;
  /**
   * The `versionKey` every finding on the failing model carries: a number for a
   * version's finding, `null` for a sequence- or collection-level finding,
   * which omits it. Unset: not graded by the row.
   */
  versionKey?: number | null;
}

const CASTSEQUENCE = "/castsequence 133, 11366";

const CASES: Record<string, RuleCase> = {
  // ----- Errors ------------------------------------------------------------
  E_BLOCK_255: {
    fail: {
      model: sequence([macro("/cast 133")]),
      seams: { compileVersion: compiledTo(compiledSteps(1, { blockLengths: { "1": 256 } })) },
    },
    pass: {
      model: sequence([macro("/cast 133")]),
      seams: { compileVersion: compiledTo(compiledSteps(1, { blockLengths: { "1": 255 } })) },
    },
    blockPath: "1",
  },
  E_STEPS_255: {
    fail: {
      model: sequence([macro("/cast 133")]),
      seams: { compileVersion: compiledTo(compiledSteps(256)) },
    },
    pass: {
      model: sequence([macro("/cast 133")]),
      seams: { compileVersion: compiledTo(compiledSteps(255)) },
    },
    versionKey: 1,
  },
  E_UNKNOWN_COMMAND: {
    fail: withBlock(macro("/casts 133")),
    pass: withBlock(macro("/cast 133")),
    blockPath: "1",
  },
  E_UNKNOWN_CONDITIONAL: {
    fail: withBlock(macro("/cast [combatt] 133")),
    pass: withBlock(macro("/cast [combat] 133")),
    blockPath: "1",
  },
  E_TALENT_COND: {
    fail: withBlock(macro("/cast [talent:7/3] 133")),
    pass: withBlock(macro("/cast [known:133] 133")),
    blockPath: "1",
  },
  E_ITEM_VIA_CAST: {
    fail: withBlock(macro("/cast 13")),
    pass: withBlock(macro("/use 13")),
    blockPath: "1",
  },
  E_SPELL_VIA_USE: {
    fail: withBlock(macro("/use 133")),
    pass: withBlock(macro("/cast 133")),
    blockPath: "1",
  },
  E_CURSOR_ON_STRUCTURED_BLOCK: {
    fail: withBlock({ Type: "Action", type: "spell", spell: 2120, unit: "cursor" }),
    pass: withBlock({ Type: "Action", type: "spell", spell: 2120, unit: "target" }),
    blockPath: "1",
  },
  E_CASTSEQ_UNKNOWN_SPELL: {
    fail: {
      model: sequence([macro(CASTSEQUENCE)]),
      context: { level: 10, knownSpells: new Set([133]) },
    },
    pass: {
      model: sequence([macro(CASTSEQUENCE)]),
      context: { level: 10, knownSpells: new Set([133, 11366]) },
    },
    blockPath: "1",
  },
  E_CASTSEQ_GEN_SPENDER: {
    fail: withBlock(macro("/castsequence 35395, 85256")),
    pass: withBlock(macro("/castsequence 35395, 853")),
    blockPath: "1",
  },
  E_CLICK_INTO_MACRO_BLOCKS: {
    fail: { model: stubAndSequence(macro("/cast 133")) },
    pass: { model: stubAndSequence({ Type: "Action", type: "spell", spell: 133 }) },
  },
  E_TYPE_CASE: {
    fail: withBlock({ Type: "spell", type: "Action", spell: 133 }),
    pass: withBlock({ Type: "Action", type: "spell", spell: 133 }),
    blockPath: "1",
  },
  E_VERSION_ROUTE_MISSING: {
    fail: withBlock(macro("/cast 133"), { meta: { Raid: 2 } }),
    pass: withBlock(macro("/cast 133"), { meta: { Raid: 1 } }),
    versionKey: null,
  },
  E_SPECID_INVALID: {
    fail: withBlock(macro("/cast 133"), { meta: { SpecID: 14 } }),
    pass: withBlock(macro("/cast 133"), { meta: { SpecID: 13 } }),
    versionKey: null,
  },
  E_GSEVERSION: {
    fail: withBlock(macro("/cast 133"), { meta: { GSEVersion: 3200 } }),
    pass: withBlock(macro("/cast 133"), { meta: { GSEVersion: 3201 } }),
    versionKey: null,
  },
  E_EMPTY_VERSION: {
    fail: { model: sequence([]) },
    pass: { model: sequence([macro("/cast 133")]) },
    versionKey: 1,
  },
  E_RESERVED_NAME: {
    fail: { model: collectionWithMember("Sequences", "__proto__") },
    pass: { model: collectionWithMember("Sequences", "SCG_FIRE") },
    versionKey: null,
  },

  // ----- Warnings ----------------------------------------------------------
  W_KEYPRESS_LEGACY: {
    fail: withBlock(macro("/cast 133"), { version: { KeyPress: ["/startattack"] } }),
    pass: withBlock(macro("/cast 133")),
    versionKey: 1,
  },
  W_GCD_IN_REPEAT: {
    fail: { model: sequence([repeatBlock("/cast 133", 2), macro("/cast 11366")]) },
    pass: { model: sequence([repeatBlock("/cast 133", 3), macro("/cast 11366")]) },
    blockPath: "1",
  },
  W_INTERRUPT_IN_BODY: {
    fail: withBlock(macro("/cast 2139")),
    pass: withBlock(macro("/cast 133")),
    blockPath: "1",
  },
  W_COOLDOWN_NO_COMBAT: {
    fail: withBlock(macro("/cast 190319")),
    pass: withBlock(macro("/cast [combat] 190319")),
    blockPath: "1",
  },
  W_CHANNEL_NO_NOCHANNELING: {
    fail: { model: sequence([macro("/cast 108839")]), context: { channellingSpec: true } },
    pass: {
      model: sequence([macro("/cast [nochanneling] 108839")]),
      context: { channellingSpec: true },
    },
    blockPath: "1",
  },
  W_TRINKET_DOUBLE_INJECT: {
    fail: withBlock(macro("/use 13"), { version: { InbuiltVariables: { Trinket1: true } } }),
    pass: withBlock(macro("/use 13"), { version: { InbuiltVariables: {} } }),
  },
  W_RESET_SECONDS: {
    fail: withBlock(macro("/castsequence reset=8 133, 11366")),
    pass: withBlock(macro("/castsequence reset=combat 133, 11366")),
    blockPath: "1",
  },
  W_NULL_TERMINATOR: {
    fail: withBlock(macro("/castsequence reset=combat 133, 11366, null")),
    pass: withBlock(macro("/castsequence reset=combat 133, 11366")),
    blockPath: "1",
  },
  W_PRIORITY_TOO_LONG: {
    fail: withBlock(loop("Priority", casts(16))),
    pass: withBlock(loop("Priority", casts(15))),
    blockPath: "1",
  },
  W_PAUSE_IN_PRIORITY: {
    fail: withBlock(
      loop("Priority", [macro("/cast 133"), pause({ Clicks: 2 }), macro("/cast 11366")]),
    ),
    pass: withBlock(
      loop("Sequential", [macro("/cast 133"), pause({ Clicks: 2 }), macro("/cast 11366")]),
    ),
  },
  W_PAUSE_MS: {
    fail: { model: sequence([macro("/cast 133"), pause({ MS: 2000 })]) },
    pass: { model: sequence([macro("/cast 133"), pause({ Clicks: 8 })]) },
    blockPath: "2",
  },
  W_CLICK_RATE_LOW: {
    fail: { model: sequence([macro("/cast 133")]), context: { clickRateMs: 99 } },
    pass: { model: sequence([macro("/cast 133")]), context: { clickRateMs: 100 } },
  },
  W_TARGETENEMY: {
    fail: withBlock(macro("/targetenemy [dead]")),
    pass: withBlock(macro("/cleartarget [dead]")),
    blockPath: "1",
  },
  W_SPELL_NAME: {
    fail: withBlock(macro("/cast Fireball")),
    pass: withBlock(macro("/cast 133")),
    blockPath: "1",
  },
  W_TOGGLE_NO_BANG: {
    fail: withBlock(macro("/cast 31884")),
    pass: withBlock(macro("/cast !31884")),
    blockPath: "1",
  },
  W_CHAT_IN_BODY: {
    fail: withBlock(macro("/say pull")),
    pass: withBlock(macro("/startattack")),
    blockPath: "1",
  },
  W_OVER_DISCORD: {
    fail: { model: sequence([macro("/cast 133")]), seams: { encode: encodedTo(2001) } },
    pass: { model: sequence([macro("/cast 133")]), seams: { encode: encodedTo(2000) } },
  },
  W_OVER_DISCORD_NITRO: {
    fail: { model: sequence([macro("/cast 133")]), seams: { encode: encodedTo(4001) } },
    pass: { model: sequence([macro("/cast 133")]), seams: { encode: encodedTo(4000) } },
  },
  W_NO_DEPENDENCIES: {
    fail: withBlock(ifBlock("=GSE.V.Foo()", [macro("/cast 133")]), {
      meta: { Dependencies: undefined },
    }),
    pass: withBlock(ifBlock("=GSE.V.Foo()", [macro("/cast 133")]), {
      meta: { Dependencies: { Variables: ["Foo"], Sequences: [], Macros: [] } },
    }),
  },
  W_CHECKSUM_PRESENT: {
    fail: withBlock(macro("/cast 133"), { meta: { Checksum: "v1:0badf00d" } }),
    pass: withBlock(macro("/cast 133")),
    versionKey: null,
  },
  W_UNKNOWN_BLOCK_TYPE: {
    fail: withBlock({ Type: "Conditional", type: "macro", macro: "/cast 133" }),
    pass: withBlock({ Type: "Action", type: "macro", macro: "/cast 133" }),
    blockPath: "1",
  },
  W_UNKNOWN_SECURE_TYPE: {
    fail: withBlock({ Type: "Action", type: "flightstyle", macro: "/cast 133" }),
    pass: withBlock({ Type: "Action", type: "macro", macro: "/cast 133" }),
    blockPath: "1",
  },
  W_UNKNOWN_STEP_FUNCTION: {
    fail: withBlock(loop("WeightedRandom", [macro("/cast 133"), macro("/cast 11366")])),
    pass: withBlock(loop("Sequential", [macro("/cast 133"), macro("/cast 11366")])),
    blockPath: "1",
  },
  W_RANDOM_REPEAT: {
    fail: withBlock(loop("Random", [macro("/cast 133"), macro("/cast 11366")], { Repeat: "2" })),
    pass: withBlock(loop("Random", [macro("/cast 133"), macro("/cast 11366")], { Repeat: "1" })),
    blockPath: "1",
  },
  W_PAUSE_NOOP: {
    fail: { model: sequence([macro("/cast 133"), pause({ Clicks: 1 }), macro("/cast 11366")]) },
    pass: { model: sequence([macro("/cast 133"), pause({ Clicks: 2 }), macro("/cast 11366")]) },
    blockPath: "2",
  },
  W_VERSION_STEPFUNCTION_IGNORED: {
    fail: {
      model: sequence([macro("/cast 133"), macro("/cast 11366")], {
        version: { StepFunction: "Priority" },
      }),
    },
    pass: { model: sequence([macro("/cast 133"), macro("/cast 11366")]) },
    versionKey: 1,
  },
  W_NO_LEVEL_CONTEXT: {
    fail: { model: sequence([macro(CASTSEQUENCE)]) },
    pass: {
      model: sequence([macro(CASTSEQUENCE)]),
      context: { level: 10, knownSpells: new Set([133, 11366]) },
    },
  },
  W_PROTO_KEY_DROPPED: {
    fail: {
      model: sequence([macro("/cast 133")]),
      context: { importFindings: [PROTO_KEY_DROPPED] },
    },
    pass: { model: sequence([macro("/cast 133")]), context: { importFindings: [] } },
    versionKey: null,
  },
};

// ---------------------------------------------------------------------------
// The catalogue and the code match exactly
// ---------------------------------------------------------------------------

describe("rule catalogue — docs/MACRO_CONVENTIONS.md §4 is the list", () => {
  it("parses both §4 tables (guard on this file, not a validator grader)", () => {
    const errors = CATALOGUE.filter((entry) => entry.severity === "error").map((e) => e.id);
    const warnings = CATALOGUE.filter((entry) => entry.severity === "warning").map((e) => e.id);
    expect(errors).toEqual(expect.arrayContaining(["E_BLOCK_255", "E_EMPTY_VERSION"]));
    expect(warnings).toEqual(
      expect.arrayContaining([
        "W_KEYPRESS_LEGACY",
        "W_OVER_DISCORD",
        "W_OVER_DISCORD_NITRO",
        "W_UNKNOWN_STEP_FUNCTION",
      ]),
    );
    expect(errors.filter((id) => !id.startsWith("E_"))).toEqual([]);
    expect(warnings.filter((id) => !id.startsWith("W_"))).toEqual([]);
  });

  it("has a failing model and a passing control for every §4 id (guard on this file, not a validator grader)", () => {
    expect(CATALOGUE_IDS.filter((id) => !(id in CASES))).toEqual([]);
  });

  it.fails(
    "ruleCatalogue() lists exactly the §4 ids, each with its table's severity (M1-06)",
    () => {
      const code = ruleCatalogue();
      const codeIds = code.map((rule) => rule.id);
      expect({
        inDocNotInCode: CATALOGUE_IDS.filter((id) => !codeIds.includes(id)),
        inCodeNotInDoc: codeIds.filter((id) => !CATALOGUE_IDS.includes(id)),
      }).toEqual({ inDocNotInCode: [], inCodeNotInDoc: [] });
      expect(new Set(codeIds).size).toBe(codeIds.length);
      expect(code.map((rule) => `${rule.id}:${rule.severity}`).sort()).toEqual(
        CATALOGUE.map((entry) => `${entry.id}:${entry.severity}`).sort(),
      );
    },
  );

  it.fails("never reports a rule id that §4 and ruleCatalogue() do not list (M1-06)", () => {
    const catalogued = ruleCatalogue().map((rule) => rule.id);
    const seen = new Set<string>();
    for (const rule of Object.values(CASES)) {
      for (const side of [rule.fail, rule.pass]) {
        for (const id of idsIn(run(side))) seen.add(id);
      }
    }
    expect(seen.size).toBeGreaterThan(0);
    expect([...seen].filter((id) => !CATALOGUE_IDS.includes(id))).toEqual([]);
    expect([...seen].filter((id) => !catalogued.includes(id))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// One row per §4 rule id
// ---------------------------------------------------------------------------

describe("each §4 rule: its minimal failing model and its passing control", () => {
  it.fails.each(CATALOGUE.map((entry): [string, FindingSeverity] => [entry.id, entry.severity]))(
    "%s (%s) is reported on its failing model and not on its passing control (M1-06)",
    (id, severity) => {
      const rule = CASES[id];
      if (rule === undefined) throw new Error(`no grader case for ${id}`);

      const failing = run(rule.fail);
      const bucket = severity === "error" ? failing.errors : failing.warnings;
      const otherBucket = severity === "error" ? failing.warnings : failing.errors;
      const hits = bucket.filter((finding) => finding.ruleId === id);
      expect(hits.length, `${id} on its failing model`).toBeGreaterThan(0);
      expect(
        otherBucket.filter((finding) => finding.ruleId === id),
        `${id} only among the ${severity}s`,
      ).toEqual([]);
      for (const hit of hits) {
        expect(hit.severity).toBe(severity);
        expect(hit.message).toMatch(/\S/);
        if (hit.fix !== undefined) expect(hit.fix).toMatch(/\S/);
      }
      if (rule.blockPath !== undefined) {
        expect(
          hits.map((finding) => [finding.blockPath, finding.versionKey]),
          `${id} at block ${rule.blockPath} of version 1`,
        ).toContainEqual([rule.blockPath, 1]);
      }
      if (rule.versionKey === null) {
        for (const hit of hits)
          expect(hit.versionKey, `${id} is not one version's`).toBeUndefined();
      } else if (rule.versionKey !== undefined) {
        for (const hit of hits)
          expect(hit.versionKey, `${id} names its version`).toBe(rule.versionKey);
      }

      expect(idsIn(run(rule.pass)), `${id} on its passing control`).not.toContain(id);
    },
  );
});

// ---------------------------------------------------------------------------
// Finding shape: ruleId, severity, blockPath, message, fix
// ---------------------------------------------------------------------------

describe("findings carry ruleId, severity, blockPath, message and fix", () => {
  const TALENT_LINE = "/cast [talent:7/3] 133";

  it.fails("a finding inside a Loop carries the dotted 1-based path of its block (M1-06)", () => {
    const model = sequence([
      macro("/cast 133"),
      loop("Sequential", [macro("/cast 11366"), macro(TALENT_LINE)]),
    ]);
    const hits = run({ model }).errors.filter((finding) => finding.ruleId === "E_TALENT_COND");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      ruleId: "E_TALENT_COND",
      severity: "error",
      blockPath: "2.2",
      versionKey: 1,
    });
    expect(hits[0]?.message).toMatch(/\S/);
    expect(hits[0]?.fix).toMatch(/\S/);
  });

  const withFoo = { meta: { Dependencies: { Variables: ["Foo"], Sequences: [], Macros: [] } } };

  it.fails.each([
    ["true branch", [macro(TALENT_LINE)], [macro("/cast 133")], "1.1.1"],
    ["false branch", [macro("/cast 133")], [macro(TALENT_LINE)], "1.2.1"],
  ] as [string, GseBlock[], GseBlock[], string][])(
    "an If block's %s is validated and its path is %s's (M1-06)",
    (_label, whenTrue, whenFalse, blockPath) => {
      const model = sequence([ifBlock("=GSE.V.Foo()", whenTrue, whenFalse)], withFoo);
      const hits = run({ model }).errors.filter((finding) => finding.ruleId === "E_TALENT_COND");
      expect(hits.map((finding) => finding.blockPath)).toEqual([blockPath]);
    },
  );

  // The documented replacement for each: AGENTS.md ("Use `[known:<id>]` or an
  // If-block variable"); MACRO_CONVENTIONS §1 (items and trinkets use `/use`,
  // `/cast` resolves to the spell); §4 W_PAUSE_MS ("offer conversion to Clicks").
  it.fails.each([
    ["E_TALENT_COND", /known:|\bIf\b/],
    ["E_ITEM_VIA_CAST", /\/use\b/],
    ["E_SPELL_VIA_USE", /\/cast\b/],
    ["W_PAUSE_MS", /Clicks/],
  ] as [string, RegExp][])(
    "%s offers a fix naming the documented replacement (M1-06)",
    (id, pattern) => {
      const rule = CASES[id];
      if (rule === undefined) throw new Error(`no grader case for ${id}`);
      const hits = allFindings(run(rule.fail)).filter((finding) => finding.ruleId === id);
      expect(hits.length).toBeGreaterThan(0);
      for (const hit of hits) expect(hit.fix).toMatch(pattern);
    },
  );

  it.fails(
    "every finding has a message, and errors and warnings split by severity and id prefix (M1-06)",
    () => {
      let checked = 0;
      for (const [caseId, rule] of Object.entries(CASES)) {
        for (const side of [rule.fail, rule.pass]) {
          const report = run(side);
          for (const finding of report.errors) {
            expect(finding.severity, caseId).toBe("error");
            expect(finding.ruleId, caseId).toMatch(/^E_/);
            expect(finding.message, caseId).toMatch(/\S/);
            checked += 1;
          }
          for (const finding of report.warnings) {
            expect(finding.severity, caseId).toBe("warning");
            expect(finding.ruleId, caseId).toMatch(/^W_/);
            expect(finding.message, caseId).toMatch(/\S/);
            checked += 1;
          }
        }
      }
      expect(checked).toBeGreaterThan(0);
    },
  );
});

// ---------------------------------------------------------------------------
// Level context
// ---------------------------------------------------------------------------

describe("level context", () => {
  const model = sequence([macro(CASTSEQUENCE)]);

  it.fails(
    "with no level, reports no E_CASTSEQ_UNKNOWN_SPELL but warns W_NO_LEVEL_CONTEXT (M1-06)",
    () => {
      const report = run({ model });
      expect(idsIn(report)).not.toContain("E_CASTSEQ_UNKNOWN_SPELL");
      const missing = report.warnings.filter((finding) => finding.ruleId === "W_NO_LEVEL_CONTEXT");
      expect(missing.length).toBeGreaterThan(0);
      for (const finding of missing) {
        expect(finding.severity).toBe("warning");
        expect(finding.message).toMatch(/\S/);
      }
      expect(errorIds(report)).not.toContain("W_NO_LEVEL_CONTEXT");
    },
  );

  it.fails(
    "with a level, a castsequence spell not known at it is E_CASTSEQ_UNKNOWN_SPELL and the level warning is gone (M1-06)",
    () => {
      const report = run({ model, context: { level: 10, knownSpells: new Set([133]) } });
      const hits = report.errors.filter((finding) => finding.ruleId === "E_CASTSEQ_UNKNOWN_SPELL");
      expect(hits.map((finding) => finding.blockPath)).toContain("1");
      expect(idsIn(report)).not.toContain("W_NO_LEVEL_CONTEXT");
    },
  );

  // MACRO_CONVENTIONS §5.7: `/cast <id>` of an unlearned spell is skipped, which
  // is what makes a levelling sequence degrade gracefully. Only /castsequence stalls.
  it.fails(
    "a plain /cast of a spell not known at the level is not E_CASTSEQ_UNKNOWN_SPELL (M1-06)",
    () => {
      const report = run({
        model: sequence([macro("/cast 11366")]),
        context: { level: 10, knownSpells: new Set([133]) },
      });
      expect(idsIn(report)).not.toContain("E_CASTSEQ_UNKNOWN_SPELL");
    },
  );
});

// ---------------------------------------------------------------------------
// stepCount and blockLengths come from the compiler
// ---------------------------------------------------------------------------

describe("stepCount, blockLengths and the compiled limits come from compileVersion()", () => {
  const versionOne: Version = { Label: "one", Actions: [macro("/cast 133")] };
  const versionThree: Version = { Label: "three", Actions: [macro("/cast 11366")] };
  const twoVersions = sequence([], { versions: { "1": versionOne, "3": versionThree } });

  // Deliberately not self-consistent: each fake returns one 9-character step
  // ("/cast 133"), while its stepCount and blockLengths say otherwise. A report
  // that recounts steps or remeasures text disagrees with the fake.
  const RESULT_ONE = compiledSteps(1, { stepCount: 3, blockLengths: { "1": 18, "2": 25 } });
  const RESULT_THREE = compiledSteps(1, { stepCount: 7, blockLengths: { "1": 40, "2.1": 12 } });
  const fakeForTwoVersions = () =>
    vi.fn((version: Version, _options?: CompileOptions) =>
      version.Label === "three" ? RESULT_THREE : RESULT_ONE,
    );

  it.fails(
    "stepCount is each version's compileVersion().stepCount as returned, keyed by version (M1-06)",
    () => {
      const report = run({ model: twoVersions, seams: { compileVersion: fakeForTwoVersions() } });
      expect(report.stepCount).toEqual({ "1": 3, "3": 7 });
    },
  );

  it.fails(
    "blockLengths is each version's compileVersion().blockLengths as returned, keyed by version (M1-06)",
    () => {
      const report = run({ model: twoVersions, seams: { compileVersion: fakeForTwoVersions() } });
      expect(report.blockLengths).toEqual({
        "1": { "1": 18, "2": 25 },
        "3": { "1": 40, "2.1": 12 },
      });
    },
  );

  it.fails(
    "compileVersion() receives each version with its integer versionKey and the context's click rate (M1-06)",
    () => {
      const fake = fakeForTwoVersions();
      run({ model: twoVersions, context: { clickRateMs: 150 }, seams: { compileVersion: fake } });
      expect(fake).toHaveBeenCalledWith(
        versionOne,
        expect.objectContaining({ versionKey: 1, clickRateMs: 150 }),
      );
      expect(fake).toHaveBeenCalledWith(
        versionThree,
        expect.objectContaining({ versionKey: 3, clickRateMs: 150 }),
      );
    },
  );

  it.fails.each([
    [254, false],
    [255, false],
    [256, true],
  ] as [number, boolean][])(
    "E_BLOCK_255: compileVersion() gives block 1 a length of %i → reported: %s (M1-06)",
    (length, reported) => {
      // The authored block is "/cast 133"; only the fake's number can cross 255.
      const report = run({
        model: sequence([macro("/cast 133")]),
        seams: { compileVersion: compiledTo(compiledSteps(1, { blockLengths: { "1": length } })) },
      });
      expect(report.blockLengths).toEqual({ "1": { "1": length } });
      const hits = report.errors.filter((finding) => finding.ruleId === "E_BLOCK_255");
      expect(hits.map((finding) => [finding.blockPath, finding.versionKey])).toEqual(
        reported ? [["1", 1]] : [],
      );
    },
  );

  it.fails.each([
    [254, false],
    [255, false],
    [256, true],
  ] as [number, boolean][])(
    "E_STEPS_255: compileVersion() returns stepCount %i → reported: %s (M1-06)",
    (count, reported) => {
      const report = run({
        model: sequence([macro("/cast 133")]),
        seams: { compileVersion: compiledTo(compiledSteps(count)) },
      });
      expect(report.stepCount).toEqual({ "1": count });
      const hits = report.errors.filter((finding) => finding.ruleId === "E_STEPS_255");
      expect(hits.length > 0).toBe(reported);
      for (const hit of hits) expect(hit.versionKey).toBe(1);
    },
  );

  it.fails(
    "E_STEPS_255 names the version that crossed 255: key 3 at 256 steps, not key 1 at 255 (M1-06)",
    () => {
      const fake = vi.fn((version: Version, _options?: CompileOptions) =>
        version.Label === "three"
          ? compiledSteps(256, {
              findings: [
                {
                  ruleId: "E_STEPS_255",
                  severity: "error",
                  blockPath: "3",
                  message: "256 compiled steps; GSE allows 255.",
                },
              ],
            })
          : compiledSteps(255),
      );
      const report = run({ model: twoVersions, seams: { compileVersion: fake } });
      expect(report.stepCount).toEqual({ "1": 255, "3": 256 });
      const hits = report.errors.filter((finding) => finding.ruleId === "E_STEPS_255");
      expect(hits.length).toBeGreaterThan(0);
      for (const hit of hits) expect(hit.versionKey).toBe(3);
    },
  );

  it.fails(
    "E_EMPTY_VERSION follows compileVersion()'s stepCount, not the authored Actions (M1-06)",
    () => {
      const model = sequence([macro("/cast 133")]);
      const empty = run({ model, seams: { compileVersion: compiledTo(compiledSteps(0)) } });
      const hits = empty.errors.filter((finding) => finding.ruleId === "E_EMPTY_VERSION");
      expect(hits.length).toBeGreaterThan(0);
      for (const hit of hits) expect(hit.versionKey).toBe(1);
      const oneStep = run({ model, seams: { compileVersion: compiledTo(compiledSteps(1)) } });
      expect(idsIn(oneStep)).not.toContain("E_EMPTY_VERSION");
    },
  );

  it.fails(
    "without a compiler seam, stepCount and blockLengths are @gse/core compileVersion()'s own (M1-06)",
    () => {
      const version: Version = {
        Label: "Default",
        Actions: [
          loop("Priority", [macro("/cast 133"), macro("/cast 11366"), macro("/cast 2120")]),
        ],
      };
      const report = validate(sequence([], { versions: { "1": version } }), BASE_CONTEXT, {
        encode: () => SHORT_EXPORT,
      });
      // Priority over three children walks 1 · 1 2 · 1 2 3: six steps
      // (docs/GSE_FORMAT.md §2.4, n(n+1)/2).
      expect(report.stepCount).toEqual({ "1": 6 });
      const own = compileVersion(version, { clickRateMs: 250, versionKey: 1 });
      expect(report.stepCount).toEqual({ "1": own.stepCount });
      expect(report.blockLengths).toEqual({ "1": own.blockLengths });
    },
  );
});

// ---------------------------------------------------------------------------
// Version identity: versionKey (§4 finding shape, decided 2026-09-14)
// ---------------------------------------------------------------------------

describe("a version's findings carry versionKey; sequence-level findings do not", () => {
  const TALENT_LINE = "/cast [talent:7/3] 133";

  const talentInVersionsOneAndThree = (meta: Record<string, unknown> = {}): Sequence =>
    sequence([], {
      versions: {
        "1": { Label: "Default", Actions: [macro(TALENT_LINE)] },
        "3": { Label: "Raid", Actions: [macro(TALENT_LINE)] },
      },
      meta: { Raid: 3, ...meta },
    });

  it.fails(
    'the same blockPath "1" in versions 1 and 3 gives two findings told apart by versionKey (M1-06)',
    () => {
      const hits = run({ model: talentInVersionsOneAndThree() }).errors.filter(
        (finding) => finding.ruleId === "E_TALENT_COND",
      );
      expect(hits).toHaveLength(2);
      expect(hits).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ blockPath: "1", versionKey: 1 }),
          expect.objectContaining({ blockPath: "1", versionKey: 3 }),
        ]),
      );
    },
  );

  it.fails("sequence-level findings in the same report carry no versionKey (M1-06)", () => {
    const report = run({ model: talentInVersionsOneAndThree({ SpecID: 14, GSEVersion: 3200 }) });
    const sequenceLevel = report.errors.filter(
      (finding) => finding.ruleId === "E_SPECID_INVALID" || finding.ruleId === "E_GSEVERSION",
    );
    expect(new Set(sequenceLevel.map((finding) => finding.ruleId))).toEqual(
      new Set(["E_SPECID_INVALID", "E_GSEVERSION"]),
    );
    for (const finding of sequenceLevel) {
      expect(finding.versionKey, finding.ruleId).toBeUndefined();
    }
    const versionLevel = report.errors.filter((finding) => finding.ruleId === "E_TALENT_COND");
    expect(versionLevel.map((finding) => finding.versionKey)).toEqual(
      expect.arrayContaining([1, 3]),
    );
  });

  it.fails(
    "a version-level finding names its own version: E_EMPTY_VERSION on key 3 (M1-06)",
    () => {
      const model = sequence([], {
        versions: {
          "1": { Label: "Default", Actions: [macro("/cast 133")] },
          "3": { Label: "Raid", Actions: [] },
        },
        meta: { Raid: 3 },
      });
      const hits = run({ model }).errors.filter((finding) => finding.ruleId === "E_EMPTY_VERSION");
      expect(hits.length).toBeGreaterThan(0);
      for (const hit of hits) expect(hit.versionKey).toBe(3);
    },
  );
});

// ---------------------------------------------------------------------------
// Decode findings: ValidationContext.importFindings (§4 W_PROTO_KEY_DROPPED)
// ---------------------------------------------------------------------------

describe("decode findings in ValidationContext.importFindings are re-reported unchanged", () => {
  const model = sequence([macro("/cast 133")]);

  const IN_TALENTS: SchemaFinding = {
    ruleId: "W_PROTO_KEY_DROPPED",
    severity: "warning",
    path: "MetaData.Talents.__proto__",
    message: "Dropped an own __proto__ key at MetaData.Talents.__proto__ (ADR-0011).",
  };

  // docs/GSE_FORMAT.md §9, Collection envelope (decided 2026-09-14, M1-03T).
  const ON_ENVELOPE: SchemaFinding = {
    ruleId: "W_PROTO_KEY_DROPPED",
    severity: "warning",
    path: "$envelope.__proto__",
    message: "Dropped an own __proto__ key at $envelope.__proto__ (ADR-0011).",
  };

  it.fails(
    "each import finding comes back once among the warnings, equal to what was passed, §9 path included (M1-06)",
    () => {
      const passed = [PROTO_KEY_DROPPED, IN_TALENTS, ON_ENVELOPE].map((finding) =>
        Object.freeze({ ...finding }),
      );
      const report = run({ model, context: { importFindings: Object.freeze(passed) } });
      for (const input of passed) {
        const hits = report.warnings.filter(
          (finding) => finding.ruleId === input.ruleId && finding.path === input.path,
        );
        expect(hits, input.path).toHaveLength(1);
        expect(hits[0]).toEqual(input);
        expect(hits[0]?.blockPath, input.path).toBeUndefined();
        expect(hits[0]?.versionKey, input.path).toBeUndefined();
      }
      expect(report.errors.filter((finding) => finding.ruleId === "W_PROTO_KEY_DROPPED")).toEqual(
        [],
      );
    },
  );

  it.fails("with no import findings, validate() reports no W_PROTO_KEY_DROPPED (M1-06)", () => {
    const contexts: Partial<ValidationContext>[] = [{}, { importFindings: [] }];
    for (const context of contexts) {
      expect(idsIn(run({ model, context }))).not.toContain("W_PROTO_KEY_DROPPED");
    }
  });
});

// ---------------------------------------------------------------------------
// E_RESERVED_NAME (ADR-0011 as amended 2026-09-13)
// ---------------------------------------------------------------------------

describe("E_RESERVED_NAME: __proto__ is the only reserved Collection member name", () => {
  it("builds every member as an own data property on an ordinary object (guard on this file, not a validator grader)", () => {
    for (const record of MEMBER_RECORDS) {
      for (const name of ["__proto__", "constructor", "prototype"]) {
        const model = collectionWithMember(record, name) as unknown as Record<string, object>;
        const members = model[record];
        expect(Object.keys(members ?? {}), `${record}.${name}`).toEqual([name]);
        expect(Object.getPrototypeOf(members), `${record}.${name}`).toBe(Object.prototype);
      }
    }
  });

  const reservedHits = (record: MemberRecord): Finding[] =>
    run({ model: collectionWithMember(record, "__proto__") }).errors.filter(
      (finding) => finding.ruleId === "E_RESERVED_NAME",
    );

  it.fails.each(MEMBER_RECORDS.map((record): [MemberRecord] => [record]))(
    "a %s member named __proto__ is an error with no versionKey and no blockPath (M1-06)",
    (record) => {
      const hits = reservedHits(record);
      expect(hits.length).toBeGreaterThan(0);
      for (const hit of hits) {
        expect(hit.versionKey).toBeUndefined();
        expect(hit.blockPath).toBeUndefined();
      }
    },
  );

  // §4 finding shape: model findings keep the docs/GSE_FORMAT.md §9 path, which
  // is how ReservedNameError names the member at parse time (M1-01T).
  it.fails.each(MEMBER_RECORDS.map((record): [MemberRecord] => [record]))(
    "a %s member named __proto__ is named by its §9 path (M1-06)",
    (record) => {
      const hits = reservedHits(record);
      expect(hits.length).toBeGreaterThan(0);
      for (const hit of hits) expect(hit.path).toBe(`${record}.__proto__`);
    },
  );

  it.fails.each(
    MEMBER_RECORDS.flatMap((record) =>
      ["constructor", "prototype", "SCG_FIRE"].map((name): [MemberRecord, string] => [
        record,
        name,
      ]),
    ),
  )("a %s member named %s is valid (M1-06)", (record, name) => {
    expect(idsIn(run({ model: collectionWithMember(record, name) }))).not.toContain(
      "E_RESERVED_NAME",
    );
  });
});

// ---------------------------------------------------------------------------
// exportLength and the Discord limits come from the encoder
// ---------------------------------------------------------------------------

describe("exportLength and W_OVER_DISCORD come from encode()", () => {
  it.fails(
    "exportLength is the injected encoder's output length; a Sequence is encoded as a sequence (M1-06)",
    () => {
      const model = sequence([macro("/cast 133")]);
      const fake = vi.fn((_kind: GseObjectKind, _value: GseObject) => `!GSE3!${"A".repeat(2995)}`);
      const report = validate(model, BASE_CONTEXT, { encode: fake });
      expect(report.exportLength).toBe(3001);
      expect(fake).toHaveBeenCalledWith("sequence", model);
    },
  );

  it.fails.each([
    [2000, [], ["W_OVER_DISCORD", "W_OVER_DISCORD_NITRO"]],
    [2001, ["W_OVER_DISCORD"], ["W_OVER_DISCORD_NITRO"]],
    [4000, ["W_OVER_DISCORD"], ["W_OVER_DISCORD_NITRO"]],
    [4001, ["W_OVER_DISCORD_NITRO"], []],
  ] as [number, string[], string[]][])(
    "an export of %i characters reports %j and not %j (M1-06)",
    (length, present, absent) => {
      const report = run({
        model: sequence([macro("/cast 133")]),
        seams: { encode: encodedTo(length) },
      });
      expect(report.exportLength).toBe(length);
      for (const id of present) expect(warningIds(report)).toContain(id);
      for (const id of absent) expect(idsIn(report)).not.toContain(id);
    },
  );
});

// ---------------------------------------------------------------------------
// Boundary tables
// ---------------------------------------------------------------------------

describe("boundary tables", () => {
  const plain = macro("/cast 133");

  // docs/GSE_FORMAT.md §2.1, Storage.lua:1218 contextVersionPriority, plus
  // Default: §4 E_VERSION_ROUTE_MISSING covers "a context key (or `Default`)".
  const ROUTING_KEYS = [
    "Scenario",
    "Arena",
    "PVP",
    "Raid",
    "Mythic",
    "MythicPlus",
    "Heroic",
    "Dungeon",
    "Timewalking",
    "Party",
    "Default",
  ];

  // §4: the schema accepts any non-negative integer as a route, 0 included, and
  // this rule is where a dangling one is caught. Versions is {1} in every row.
  it.fails.each(
    ROUTING_KEYS.flatMap((key) => [
      { key, route: 0, reported: true },
      { key, route: 1, reported: false },
      { key, route: 2, reported: true },
    ]),
  )(
    "E_VERSION_ROUTE_MISSING: MetaData.$key = $route with Versions {1} → reported: $reported (M1-06)",
    ({ key, route, reported }) => {
      const report = run(withBlock(plain, { meta: { [key]: route } }));
      const hits = report.errors.filter((finding) => finding.ruleId === "E_VERSION_ROUTE_MISSING");
      expect(hits.length > 0).toBe(reported);
      for (const hit of hits) expect(hit.versionKey, "a route is sequence-level").toBeUndefined();
    },
  );

  it.fails(
    "E_VERSION_ROUTE_MISSING follows sparse Versions {1, 3}: Raid 3 exists, Raid 2 does not (M1-06)",
    () => {
      const versions = {
        "1": { Label: "Default", Actions: [plain] },
        "3": { Label: "Raid", Actions: [plain] },
      };
      expect(errorIds(run({ model: sequence([], { versions, meta: { Raid: 2 } }) }))).toContain(
        "E_VERSION_ROUTE_MISSING",
      );
      expect(idsIn(run({ model: sequence([], { versions, meta: { Raid: 3 } }) }))).not.toContain(
        "E_VERSION_ROUTE_MISSING",
      );
    },
  );

  // docs/GSE_FORMAT.md §5 — GSE.SpecIDClassList (Statics.lua:95-150).
  const SPEC_IDS = [
    62, 63, 64, 65, 66, 70, 71, 72, 73, 102, 103, 104, 105, 250, 251, 252, 253, 254, 255, 256, 257,
    258, 259, 260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270, 577, 581, 1480, 1467, 1468,
    1473,
  ];
  const CLASS_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];

  it("transcribes 40 spec ids and 13 class ids (guard on this file, not a validator grader)", () => {
    expect(new Set(SPEC_IDS).size).toBe(40);
    expect(new Set(CLASS_IDS).size).toBe(13);
  });

  it.fails.each([
    ["Global", 0] as [string, number],
    ...CLASS_IDS.map((id): [string, number] => ["class", id]),
    ...SPEC_IDS.map((id): [string, number] => ["spec", id]),
  ])("E_SPECID_INVALID: %s id %i is valid (M1-06)", (_kind, specId) => {
    expect(idsIn(run(withBlock(plain, { meta: { SpecID: specId } })))).not.toContain(
      "E_SPECID_INVALID",
    );
  });

  // §4: SpecID missing, null, or not 0, 1–13 or a known spec id. `sequence()`
  // drops a MetaData key set to undefined, so "missing" has no SpecID key at all.
  it.fails.each([
    ["-1", -1],
    ["14", 14],
    ["61", 61],
    ["74", 74],
    ["1466", 1466],
    ["1474", 1474],
    ["missing", undefined],
    ["null", null],
  ] as [string, unknown][])("E_SPECID_INVALID: SpecID %s is an error (M1-06)", (_label, specId) => {
    const report = run(withBlock(plain, { meta: { SpecID: specId } }));
    const hits = report.errors.filter((finding) => finding.ruleId === "E_SPECID_INVALID");
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) expect(hit.versionKey).toBeUndefined();
  });

  it.fails.each([
    ["missing", undefined, true],
    ['non-numeric "3300"', "3300", true],
    ["3199", 3199, true],
    ["3200", 3200, true],
    ["3201", 3201, false],
    ["3300", 3300, false],
  ] as [string, unknown, boolean][])(
    "E_GSEVERSION: GSEVersion %s (%j) → reported: %s (M1-06)",
    (_label, gseVersion, reported) => {
      const report = run(withBlock(plain, { meta: { GSEVersion: gseVersion } }));
      expect(errorIds(report).includes("E_GSEVERSION")).toBe(reported);
    },
  );

  it.fails.each([
    [99, true],
    [100, false],
    [101, false],
  ] as [number, boolean][])(
    "W_CLICK_RATE_LOW: click rate %i ms → reported: %s (M1-06)",
    (clickRateMs, reported) => {
      const report = run({ model: sequence([plain]), context: { clickRateMs } });
      expect(warningIds(report).includes("W_CLICK_RATE_LOW")).toBe(reported);
    },
  );

  it.fails.each([
    [14, false],
    [15, false],
    [16, true],
  ] as [number, boolean][])(
    "W_PRIORITY_TOO_LONG: %i children in one Priority loop → reported: %s (M1-06)",
    (children, reported) => {
      const report = run(withBlock(loop("Priority", casts(children))));
      expect(warningIds(report).includes("W_PRIORITY_TOO_LONG")).toBe(reported);
    },
  );

  it.fails.each([
    ["Interval 1, GCD spell", 1, "/cast 133", true],
    ["Interval 2, GCD spell", 2, "/cast 133", true],
    ['Interval "2", GCD spell', "2", "/cast 133", true],
    ["no Interval (GSE defaults it to 2), GCD spell", undefined, "/cast 133", true],
    ["Interval 3, GCD spell", 3, "/cast 133", false],
    ["Interval 1, off-GCD spell", 1, "/cast 108839", false],
  ] as [string, string | number | undefined, string, boolean][])(
    "W_GCD_IN_REPEAT: %s (Interval %j) on %j → reported: %s (M1-06)",
    (_label, interval, line, reported) => {
      const report = run({
        model: sequence([repeatBlock(line, interval), macro("/cast 11366")]),
      });
      expect(warningIds(report).includes("W_GCD_IN_REPEAT")).toBe(reported);
    },
  );

  // docs/MACRO_CONVENTIONS.md §1, one sample line per whitelisted command.
  const WHITELISTED_COMMAND_LINES = [
    "/cast 133",
    "/spell 133",
    "/castsequence reset=combat 133, 11366",
    "/castrandom 133, 11366",
    "/use 13",
    "/userandom 13, 14",
    "/stopcasting",
    "/cancelqueuedspell",
    "/cancelaura Ice Block",
    "/cancelform",
    "/startattack",
    "/stopattack",
    "/target focus",
    "/targetenemy",
    "/targetfriend",
    "/targetlasttarget",
    "/cleartarget",
    "/focus",
    "/clearfocus",
    "/assist focus",
    "/petattack",
    "/petfollow",
    "/petstay",
    "/petpassive",
    "/petdefensive",
    "/petassist",
    "/petautocaston Growl",
    "/petautocastoff Growl",
    "/petmoveto",
    "/equip 5512",
    "/equipslot 13 5512",
    "/dismount",
    "/leavevehicle",
    "/click SCG_FIRE",
    "/stopmacro [nocombat]",
    "/swapactionbar 1 2",
    "/changeactionbar 2",
    "#showtooltip\n/cast 133",
    "-- opener\n/cast 133",
    "/cast 133\n=GSE.V.Foo()",
  ];

  it.fails.each(WHITELISTED_COMMAND_LINES.map((line): [string] => [line]))(
    "E_UNKNOWN_COMMAND: %j is whitelisted (M1-06)",
    (line) => {
      expect(idsIn(run(withBlock(macro(line))))).not.toContain("E_UNKNOWN_COMMAND");
    },
  );

  it.fails.each([["/casts 133"], ["/dance"]] as [string][])(
    "E_UNKNOWN_COMMAND: %j is an error (M1-06)",
    (line) => {
      expect(errorIds(run(withBlock(macro(line))))).toContain("E_UNKNOWN_COMMAND");
    },
  );

  // §1: chat commands are warnings inside a sequence body, not unknown commands.
  it.fails.each([["/say pull"], ["/yell pull"]] as [string][])(
    "W_CHAT_IN_BODY: %j is a warning and not E_UNKNOWN_COMMAND (M1-06)",
    (line) => {
      const report = run(withBlock(macro(line)));
      expect(warningIds(report)).toContain("W_CHAT_IN_BODY");
      expect(errorIds(report)).not.toContain("E_UNKNOWN_COMMAND");
    },
  );

  // docs/MACRO_CONVENTIONS.md §2. Every conditional accepts a `no` prefix.
  const WHITELISTED_CONDITIONALS = [
    "exists",
    "help",
    "harm",
    "dead",
    "party",
    "raid",
    "unithasvehicleui",
    "combat",
    "channeling",
    "channeling:Evocation",
    "stealth",
    "mounted",
    "flying",
    "flyable",
    "advflyable",
    "swimming",
    "indoors",
    "outdoors",
    "resting",
    "petbattle",
    "pvpcombat",
    "canexitvehicle",
    "group",
    "group:party",
    "group:raid",
    "form:1",
    "stance:2",
    "spec:1",
    "known:133",
    "known:Fireball",
    "pet:Imp",
    "equipped:Shields",
    "worn:Shields",
    "mod",
    "modifier",
    "mod:shift",
    "mod:ctrl",
    "mod:alt",
    "button:1",
    "btn:2",
    "actionbar:1",
    "bar:2",
    "bonusbar:1",
    "extrabar",
    "overridebar",
    "possessbar",
    "shapeshift",
    "vehicleui",
    "cursor",
  ];

  it.fails.each(WHITELISTED_CONDITIONALS.map((conditional): [string] => [conditional]))(
    "E_UNKNOWN_CONDITIONAL: [%s] and its no- form are whitelisted (M1-06)",
    (conditional) => {
      for (const line of [`/cast [${conditional}] 133`, `/cast [no${conditional}] 133`]) {
        expect(idsIn(run(withBlock(macro(line)))), line).not.toContain("E_UNKNOWN_CONDITIONAL");
      }
    },
  );

  const WHITELISTED_UNIT_LINES = [
    "/cast [@player] 133",
    "/cast [@target] 133",
    "/cast [@focus] 133",
    "/cast [@mouseover] 133",
    "/cast [@pet] 133",
    "/cast [@none] 133",
    "/cast [@cursor] 2120",
    "/cast [@party1] 133",
    "/cast [@party4] 133",
    "/cast [@raid1] 133",
    "/cast [@raid40] 133",
    "/cast [@arena1] 133",
    "/cast [@arena3] 133",
    "/cast [@boss1] 133",
    "/cast [@boss5] 133",
    "/cast [@targettarget] 133",
    "/cast [@focustarget] 133",
    "/cast [@focus,harm,nodead][@target,harm] 2139",
    "/cast [mod:shift] 11366; 133",
    "/use [combat,nochanneling] 13",
  ];

  it.fails.each(WHITELISTED_UNIT_LINES.map((line): [string] => [line]))(
    "E_UNKNOWN_CONDITIONAL: %j uses only whitelisted units and syntax (M1-06)",
    (line) => {
      expect(idsIn(run(withBlock(macro(line))))).not.toContain("E_UNKNOWN_CONDITIONAL");
    },
  );

  // §2: conditionals cannot express cooldowns, buffs or health; a player who
  // writes one gets an error, not a silently ignored line.
  it.fails.each([["combatt"], ["buff:Combustion"], ["cooldown:190319"], ["health:50"]] as [
    string,
  ][])("E_UNKNOWN_CONDITIONAL: [%s] is an error (M1-06)", (conditional) => {
    expect(errorIds(run(withBlock(macro(`/cast [${conditional}] 133`))))).toContain(
      "E_UNKNOWN_CONDITIONAL",
    );
  });

  const ITEM_LINK = "|cffffffff|Hitem:5512::::::::70:::::|h[Healthstone]|h|r";

  it.fails.each([
    ["trinket slot 13", "/cast 13", "/use 13"],
    ["trinket slot 14", "/cast 14", "/use 14"],
    ["trinket slot behind a conditional", "/cast [combat] 13", "/use [combat] 13"],
    ["item id", "/cast 5512", "/use 5512"],
    ["item link", `/cast ${ITEM_LINK}`, `/use ${ITEM_LINK}`],
  ] as [string, string, string][])(
    "E_ITEM_VIA_CAST: %s — /cast is an error, /use is not (M1-06)",
    (_label, viaCast, viaUse) => {
      expect(errorIds(run(withBlock(macro(viaCast))))).toContain("E_ITEM_VIA_CAST");
      expect(idsIn(run(withBlock(macro(viaUse))))).not.toContain("E_ITEM_VIA_CAST");
    },
  );

  it.fails.each([
    ["spell", { type: "spell", spell: 2120 }, "cursor"],
    ["spell", { type: "spell", spell: 2120 }, "@cursor"],
    ["item", { type: "item", item: 5512 }, "cursor"],
    ["item", { type: "item", item: 5512 }, "@cursor"],
  ] as [string, Record<string, unknown>, string][])(
    "E_CURSOR_ON_STRUCTURED_BLOCK: a %s block %j with unit %j is an error; unit target is not (M1-06)",
    (_kind, fields, unit) => {
      const onCursor = asBlock({ Type: "Action", ...fields, unit });
      const onTarget = asBlock({ Type: "Action", ...fields, unit: "target" });
      const report = run(withBlock(onCursor));
      expect(
        report.errors
          .filter((finding) => finding.ruleId === "E_CURSOR_ON_STRUCTURED_BLOCK")
          .map((finding) => finding.blockPath),
      ).toContain("1");
      expect(idsIn(run(withBlock(onTarget)))).not.toContain("E_CURSOR_ON_STRUCTURED_BLOCK");
    },
  );

  it.fails(
    "E_CURSOR_ON_STRUCTURED_BLOCK: @cursor on a macro block is the fix, not an error (M1-06)",
    () => {
      expect(idsIn(run(withBlock(macro("/cast [@cursor] 2120"))))).not.toContain(
        "E_CURSOR_ON_STRUCTURED_BLOCK",
      );
    },
  );

  it.fails(
    "E_TYPE_CASE: a block kind in lowercase `type` with no `Type` is an error (M1-06)",
    () => {
      const lowercase = asBlock({ type: "Action", macro: "/cast 133" });
      const capital = asBlock({ Type: "Action", macro: "/cast 133" });
      expect(errorIds(run(withBlock(lowercase)))).toContain("E_TYPE_CASE");
      expect(idsIn(run(withBlock(capital)))).not.toContain("E_TYPE_CASE");
    },
  );

  it.fails.each([["KeyPress"], ["KeyRelease"]] as [string][])(
    "W_KEYPRESS_LEGACY: a version carrying %s is warned (M1-06)",
    (key) => {
      const report = run(withBlock(plain, { version: { [key]: ["/startattack"] } }));
      expect(warningIds(report)).toContain("W_KEYPRESS_LEGACY");
    },
  );

  it.fails.each([
    ["Trinket1", 13],
    ["Trinket2", 14],
  ] as [string, number][])(
    "W_TRINKET_DOUBLE_INJECT: InbuiltVariables.%s plus /use %i is warned; /use alone is not (M1-06)",
    (variable, slot) => {
      const line = macro(`/use ${slot}`);
      const doubled = run(withBlock(line, { version: { InbuiltVariables: { [variable]: true } } }));
      expect(warningIds(doubled)).toContain("W_TRINKET_DOUBLE_INJECT");
      const single = run(withBlock(line, { version: { InbuiltVariables: {} } }));
      expect(idsIn(single)).not.toContain("W_TRINKET_DOUBLE_INJECT");
    },
  );

  // Six known block types (docs/GSE_FORMAT.md §2.3). A finding-free fake
  // compileVersion keeps the Embed row independent of how the compiler resolves
  // embeds.
  const oneStep = compiledTo(compiledSteps(1));

  it.fails.each([
    ["Action", macro("/cast 133")],
    ["Repeat", repeatBlock("/startattack", 3)],
    ["Pause", pause({ Clicks: 2 })],
    ["Loop", loop("Sequential", [macro("/cast 133")])],
    ["If", ifBlock("=GSE.V.Foo()", [macro("/cast 133")])],
    ["Embed", asBlock({ Type: "Embed", Sequence: "Other" })],
  ] as [string, GseBlock][])("W_UNKNOWN_BLOCK_TYPE: Type %s is known (M1-06)", (_type, block) => {
    const report = run({ model: sequence([block]), seams: { compileVersion: oneStep } });
    expect(idsIn(report)).not.toContain("W_UNKNOWN_BLOCK_TYPE");
  });

  it.fails.each([["Conditional"], ["Wait"]] as [string][])(
    "W_UNKNOWN_BLOCK_TYPE: Type %s is warned at its block path (M1-06)",
    (type) => {
      // The package's own compileVersion: its findings may carry this warning
      // (CompileResult contract), so no finding-free fake stands in here.
      const block = asBlock({ Type: type, type: "macro", macro: "/cast 133" });
      const report = run({ model: sequence([block, macro("/cast 11366")]) });
      expectFindingsAt(report.warnings, "W_UNKNOWN_BLOCK_TYPE", true, "1", 1);
    },
  );

  const PAYLOADS: Record<string, Record<string, unknown>> = {
    macro: { macro: "/cast 133" },
    spell: { spell: 133 },
    item: { item: 5512 },
    pet: { action: "Growl" },
    toy: { toy: 54452 },
  };

  it.fails.each(
    ["Action", "Repeat"].flatMap((container) =>
      Object.keys(PAYLOADS).map((type): [string, string] => [container, type]),
    ),
  )("W_UNKNOWN_SECURE_TYPE: a %s block with type %s is known (M1-06)", (container, type) => {
    const block = asBlock({ Type: container, type, ...PAYLOADS[type] });
    const report = run({ model: sequence([block, macro("/cast 11366")]) });
    expect(idsIn(report)).not.toContain("W_UNKNOWN_SECURE_TYPE");
  });

  // `click` is outside macro|spell|item|pet|toy: it is the compiler's Pause
  // no-op (docs/GSE_FORMAT.md §2.4), not something an author sets.
  it.fails.each(
    ["Action", "Repeat"].flatMap((container) =>
      ["flightstyle", "click"].map((type): [string, string] => [container, type]),
    ),
  )("W_UNKNOWN_SECURE_TYPE: a %s block with type %s is warned (M1-06)", (container, type) => {
    const block = asBlock({ Type: container, type, macro: "/cast 133" });
    const report = run({ model: sequence([block, macro("/cast 11366")]) });
    expect(
      report.warnings
        .filter((finding) => finding.ruleId === "W_UNKNOWN_SECURE_TYPE")
        .map((finding) => finding.blockPath),
    ).toContain("1");
  });

  const children = [macro("/cast 133"), macro("/cast 11366")];

  const STEP_FUNCTIONS: [string, boolean][] = [
    ["Sequential", false],
    ["Priority", false],
    ["ReversePriority", false],
    ["Random", false],
    ["WeightedRandom", true],
    ["priority", true],
  ];

  // Storage.lua compares StepFunction exactly, so a lowercase "priority" is unknown.
  it.fails.each(STEP_FUNCTIONS)(
    "W_UNKNOWN_STEP_FUNCTION: a Loop with StepFunction %j → reported at the Loop: %s (M1-06)",
    (stepFunction, reported) => {
      const report = run(withBlock(loop(stepFunction, children)));
      expectFindingsAt(report.warnings, "W_UNKNOWN_STEP_FUNCTION", reported, "1", 1);
    },
  );

  // §4 (decided 2026-09-14): CompileTemplate ignores a version-level
  // StepFunction (Storage.lua:2703-2704@942d137), so any value, known or not,
  // raises W_VERSION_STEPFUNCTION_IGNORED and never W_UNKNOWN_STEP_FUNCTION.
  it.fails.each(STEP_FUNCTIONS.map(([stepFunction]): [string] => [stepFunction]))(
    "W_VERSION_STEPFUNCTION_IGNORED: a version-level StepFunction %j raises it and never W_UNKNOWN_STEP_FUNCTION (M1-06)",
    (stepFunction) => {
      const report = run({
        model: sequence(children, { version: { StepFunction: stepFunction } }),
      });
      const ignored = report.warnings.filter(
        (finding) => finding.ruleId === "W_VERSION_STEPFUNCTION_IGNORED",
      );
      expect(ignored.length).toBeGreaterThan(0);
      for (const finding of ignored) expect(finding.versionKey).toBe(1);
      expect(idsIn(report)).not.toContain("W_UNKNOWN_STEP_FUNCTION");
    },
  );

  it.fails(
    "an unknown StepFunction on both the version and a Loop gives W_UNKNOWN_STEP_FUNCTION for the Loop only (M1-06)",
    () => {
      // The Loop sits at Actions[2], so its path "2" cannot pass for version key 1.
      const model = sequence([macro("/cast 2120"), loop("WeightedRandom", children)], {
        version: { StepFunction: "WeightedRandom" },
      });
      const report = run({ model });
      expectFindingsAt(report.warnings, "W_UNKNOWN_STEP_FUNCTION", true, "2", 1);
      expect(warningIds(report)).toContain("W_VERSION_STEPFUNCTION_IGNORED");
    },
  );

  // §4 W_RANDOM_REPEAT: a Random loop with Repeat > 1 (Storage.lua:2534-2539@942d137).
  it.fails.each([
    {
      label: 'Random, Repeat "2"',
      stepFunction: "Random",
      config: { Repeat: "2" },
      reported: true,
    },
    { label: "Random, Repeat 3", stepFunction: "Random", config: { Repeat: 3 }, reported: true },
    {
      label: 'Random, Repeat "1"',
      stepFunction: "Random",
      config: { Repeat: "1" },
      reported: false,
    },
    { label: "Random, no Repeat", stepFunction: "Random", config: {}, reported: false },
    {
      label: 'Sequential, Repeat "2"',
      stepFunction: "Sequential",
      config: { Repeat: "2" },
      reported: false,
    },
  ] as {
    label: string;
    stepFunction: string;
    config: Record<string, unknown>;
    reported: boolean;
  }[])(
    "W_RANDOM_REPEAT: $label → reported at the Loop: $reported (M1-06)",
    ({ stepFunction, config, reported }) => {
      const report = run(withBlock(loop(stepFunction, children, config)));
      expectFindingsAt(report.warnings, "W_RANDOM_REPEAT", reported, "1", 1);
    },
  );

  // §4 W_PAUSE_NOOP: `Clicks: 1`, or `ceil(MS / clickRate) = 1` (Storage.lua:2559@942d137).
  it.fails.each([
    { label: "Clicks 1", fields: { Clicks: 1 }, reported: true },
    { label: "Clicks 2", fields: { Clicks: 2 }, reported: false },
    { label: "MS 250 at 250 ms, ceil(250 / 250) = 1", fields: { MS: 250 }, reported: true },
    { label: "MS 251 at 250 ms, ceil(251 / 250) = 2", fields: { MS: 251 }, reported: false },
  ] as { label: string; fields: Record<string, unknown>; reported: boolean }[])(
    "W_PAUSE_NOOP: a Pause of $label → reported at the Pause: $reported (M1-06)",
    ({ fields, reported }) => {
      const report = run({
        model: sequence([macro("/cast 133"), pause(fields), macro("/cast 11366")]),
        context: { clickRateMs: 250 },
      });
      expectFindingsAt(report.warnings, "W_PAUSE_NOOP", reported, "2", 1);
    },
  );

  it.fails.each([["editor"], ["wizard"], ["ai"]] as [ValidationContext["source"]][])(
    "W_CHECKSUM_PRESENT: a Checksum on a model from the %s is warned (M1-06)",
    (source) => {
      const report = run({
        model: sequence([plain], { meta: { Checksum: "v1:0badf00d" } }),
        context: { source },
      });
      expect(warningIds(report)).toContain("W_CHECKSUM_PRESENT");
    },
  );

  it.fails("W_CHECKSUM_PRESENT: a Checksum on an imported model is not warned (M1-06)", () => {
    const report = run({
      model: sequence([plain], { meta: { Checksum: "v1:0badf00d" } }),
      context: { source: "import" },
    });
    expect(idsIn(report)).not.toContain("W_CHECKSUM_PRESENT");
  });
});
