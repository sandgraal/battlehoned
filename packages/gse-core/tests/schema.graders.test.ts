import { afterEach, describe, expect, it } from "vitest";
import type { ZodType } from "zod";

import {
  BlockSchema,
  checkSpecId,
  CollectionSchema,
  MacroSchema,
  MetaDataSchema,
  parseWithFindings,
  ReservedNameError,
  SequenceSchema,
  VariableSchema,
  VersionSchema,
} from "../src/index";

/**
 * M1-01T — graders for `src/schema/`, flipped `it.fails` → `it` by M1-01.
 *
 * Every shape below is transcribed by hand from the documented Lua shapes in
 * `docs/GSE_FORMAT.md` §2–§5 (which cite `Statics.lua`, `Storage.lua`,
 * `Editor.lua`). These are model-shape tests, not wire-format claims: the
 * byte-level proof is the fixture round-trip in M1-03.
 *
 * Only what the ticket requires and the scaffold does not yet do is an
 * `it.fails` grader. The `control` tests pass today; they pin behaviour that
 * must not regress and prove each grader's harness (paths, inputs) is sound,
 * so a grader fails for its stated reason rather than because the test is
 * broken.
 *
 * Conductor rulings applied (2026-09-13, PR #14 review round 1):
 * - `E_SPECID_INVALID` is a `checkSpecId` finding, never a schema rejection;
 *   absent and null SpecID are invalid.
 * - Context keys and `Default` accept any non-negative integer.
 * - ADR-0011 (Proposed): an own `__proto__` key is dropped and reported
 *   (`W_PROTO_KEY_DROPPED`); reserved Collection member names are refused
 *   (`E_RESERVED_NAME`); `constructor` / `prototype` stay own data properties.
 */

type JsonObject = Record<string, unknown>;

function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

/** Walk to the object at `path`, throwing if something on the way is not an object. */
function at(root: unknown, path: readonly (string | number)[]): JsonObject {
  let node: unknown = root;
  for (const key of path) {
    if (node === null || typeof node !== "object") {
      throw new Error(`no object on the way to ${path.join(".")}`);
    }
    node = (node as Record<string | number, unknown>)[key];
  }
  if (node === null || typeof node !== "object") {
    throw new Error(`no object at ${path.join(".")}`);
  }
  return node as JsonObject;
}

function dotted(path: readonly (string | number)[], key: string): string {
  return [...path, key].map(String).join(".");
}

interface IssueLike {
  path: readonly PropertyKey[];
  errors?: readonly (readonly IssueLike[])[];
}

/** Every dotted issue path, including those nested inside union branches. */
function issuePaths(issues: readonly IssueLike[], prefix: readonly PropertyKey[] = []): string[] {
  return issues.flatMap((issue) => {
    const here = [...prefix, ...issue.path];
    const nested = (issue.errors ?? []).flatMap((branch) => issuePaths(branch, here));
    return [here.map(String).join("."), ...nested];
  });
}

function pathsOf(schema: ZodType, input: unknown): { success: boolean; paths: string[] } {
  const result = schema.safeParse(input);
  return { success: result.success, paths: result.success ? [] : issuePaths(result.error.issues) };
}

// ---------------------------------------------------------------------------
// Structural levels
// ---------------------------------------------------------------------------

/**
 * `[level, schema, JSON template, path to the object at that level]`.
 * `%U%` is replaced by the member(s) under test. Inputs go through
 * `JSON.parse` so `__proto__` is a real own property, as a CBOR decoder
 * would produce it.
 */
type Level = [string, ZodType, string, (string | number)[]];

const LEVELS: Level[] = [
  ["Sequence (top level)", SequenceSchema, '{"MetaData":{},"Versions":{},%U%}', []],
  ["MetaData", SequenceSchema, '{"MetaData":{"Name":"Ret",%U%},"Versions":{}}', ["MetaData"]],
  [
    "MetaData.Dependencies",
    SequenceSchema,
    '{"MetaData":{"Dependencies":{"Variables":["A"],%U%}},"Versions":{}}',
    ["MetaData", "Dependencies"],
  ],
  [
    "Version",
    SequenceSchema,
    '{"MetaData":{},"Versions":{"1":{"Label":"Default",%U%}}}',
    ["Versions", "1"],
  ],
  [
    "Version.InbuiltVariables",
    SequenceSchema,
    '{"MetaData":{},"Versions":{"1":{"InbuiltVariables":{"Combat":false,%U%}}}}',
    ["Versions", "1", "InbuiltVariables"],
  ],
  [
    "a block inside Version.Actions",
    SequenceSchema,
    '{"MetaData":{},"Versions":{"1":{"Actions":[{"Type":"Embed","Sequence":"X",%U%}]}}}',
    ["Versions", "1", "Actions", 0],
  ],
  ["Action block", BlockSchema, '{"Type":"Action","type":"macro","macro":"/cast 34026",%U%}', []],
  [
    "Repeat block",
    BlockSchema,
    '{"Type":"Repeat","type":"macro","macro":"/cast 34026","Interval":3,%U%}',
    [],
  ],
  ["Pause block", BlockSchema, '{"Type":"Pause","Clicks":3,%U%}', []],
  [
    "Loop block",
    BlockSchema,
    '{"1":{"Type":"Action","type":"macro","macro":"/cast 35395"},"Type":"Loop","Repeat":"3","StepFunction":"Sequential",%U%}',
    [],
  ],
  [
    "If block",
    BlockSchema,
    '{"1":[{"Type":"Action","type":"macro","macro":"/cast 85256"}],"Type":"If","Variable":"=GSE.V.MyVariable()",%U%}',
    [],
  ],
  ["Embed block", BlockSchema, '{"Type":"Embed","Sequence":"OtherSequence",%U%}', []],
  ["unknown block", BlockSchema, '{"Type":"Conditional",%U%}', []],
  [
    "Loop child",
    BlockSchema,
    '{"1":{"Type":"Action","type":"macro","macro":"/cast 35395",%U%},"Type":"Loop"}',
    ["1"],
  ],
  [
    "If branch child",
    BlockSchema,
    '{"1":[{"Type":"Pause","Clicks":2,%U%}],"2":[],"Type":"If"}',
    ["1", 0],
  ],
  ["Collection", CollectionSchema, '{"ElementCount":0,%U%}', []],
  [
    "Collection member Sequence",
    CollectionSchema,
    '{"Sequences":{"Ret":{"MetaData":{},"Versions":{},%U%}},"ElementCount":1}',
    ["Sequences", "Ret"],
  ],
  [
    "Variable",
    VariableSchema,
    '{"funct":"function()\\n    return true\\nend","name":"VarName","objectType":"VARIABLE",%U%}',
    [],
  ],
  [
    "Variable.Dependencies",
    VariableSchema,
    '{"Dependencies":{"Variables":["Other"],%U%}}',
    ["Dependencies"],
  ],
  [
    "Macro",
    MacroSchema,
    '{"name":"MyMacro","icon":134400,"text":"/cast Fireball","objectType":"MACRO",%U%}',
    [],
  ],
];

const fill = (template: string, members: string): unknown =>
  JSON.parse(template.replace("%U%", members));

const PROTO_AND_SIBLING = '"__proto__":{"kept":true},"FutureGseKey":{"kept":true}';

/** Levels where the schema already drops `__proto__` today. */
const SCHEMA_DROPS_TODAY = LEVELS.filter(([level]) => level !== "Loop child");
const SCHEMA_KEEPS_TODAY = LEVELS.filter(([level]) => level === "Loop child");

function schemaDropsProto(...[, schema, template, path]: Level): void {
  const result = schema.safeParse(fill(template, PROTO_AND_SIBLING));
  expect(result.success).toBe(true);
  const level = at(result.data, path);
  expect(hasOwn(level, "__proto__")).toBe(false);
  expect(level["FutureGseKey"]).toEqual({ kept: true });
}

describe("an own __proto__ key is dropped and reported at structural levels (ADR-0011)", () => {
  it.each(LEVELS)(
    "control (already satisfied): the %s input really carries an own __proto__ key",
    (_level, _schema, template, path) => {
      expect(hasOwn(at(fill(template, PROTO_AND_SIBLING), path), "__proto__")).toBe(true);
    },
  );

  it.each(SCHEMA_DROPS_TODAY)(
    "control (already satisfied): schema parse drops __proto__ at %s and keeps its sibling",
    schemaDropsProto,
  );

  it.fails.each(SCHEMA_KEEPS_TODAY)(
    "schema parse drops __proto__ at %s and keeps its sibling (M1-01)",
    schemaDropsProto,
  );

  it.fails.each(LEVELS)(
    "parseWithFindings drops __proto__ at %s and reports W_PROTO_KEY_DROPPED at that path (M1-01)",
    (_level, schema, template, path) => {
      const { value, findings } = parseWithFindings(schema, fill(template, PROTO_AND_SIBLING));
      const level = at(value, path);
      expect(hasOwn(level, "__proto__")).toBe(false);
      // Dropped, not assigned: a seam that swaps the level's prototype fails here.
      expect(Object.getPrototypeOf(level)).toBe(Object.prototype);
      expect("kept" in level).toBe(false);
      expect(level["FutureGseKey"]).toEqual({ kept: true });
      expect(findings).toContainEqual(
        expect.objectContaining({
          ruleId: "W_PROTO_KEY_DROPPED",
          severity: "warning",
          path: dotted(path, "__proto__"),
        }),
      );
    },
  );
});

describe("constructor and prototype stay own data properties at structural levels", () => {
  const rows: [string, ...Level][] = ["constructor", "prototype"].flatMap((key) =>
    LEVELS.map((level): [string, ...Level] => [key, ...level]),
  );

  it.each(rows)(
    "control (already satisfied): %s survives parse → serialise at %s",
    (key, _level, schema, template, path) => {
      const result = schema.safeParse(fill(template, `"${key}":{"kept":true}`));
      expect(result.success).toBe(true);
      const parsed = at(result.data, path);
      expect(hasOwn(parsed, key)).toBe(true);
      expect(Object.getOwnPropertyDescriptor(parsed, key)?.value).toEqual({ kept: true });
      const serialised = at(JSON.parse(JSON.stringify(result.data)), path);
      expect(Object.getOwnPropertyDescriptor(serialised, key)?.value).toEqual({ kept: true });
    },
  );
});

// ---------------------------------------------------------------------------
// Pollution guardrails
// ---------------------------------------------------------------------------

// File scope: whatever a grader or a broken seam leaks onto Object.prototype is
// removed before the next test, so one failure cannot mask or fake another.
afterEach(() => {
  Reflect.deleteProperty(Object.prototype, "polluted");
  Reflect.deleteProperty(Object.prototype, "kept");
});

const POLLUTERS: [string, string][] = [
  ["__proto__.polluted", '"__proto__":{"polluted":true}'],
  ["constructor.prototype.polluted", '"constructor":{"prototype":{"polluted":true}}'],
];

const POLLUTION_ROWS: [string, ...Level][] = POLLUTERS.flatMap(([label, members]) =>
  LEVELS.map((level): [string, ...Level] => [
    label,
    level[0],
    level[1],
    level[2].replace("%U%", `${members},%U%`),
    level[3],
  ]),
);

/** `value`, its JSON copy and its structuredClone copy are ordinary at the root and the level; nothing leaked. */
function expectOrdinaryAndClean(value: unknown, path: (string | number)[]): void {
  const copies = [value, JSON.parse(JSON.stringify(value)) as unknown, structuredClone(value)];
  for (const copy of copies) {
    expect(Object.getPrototypeOf(copy)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(at(copy, path))).toBe(Object.prototype);
  }
  expect(hasOwn(Object.prototype, "polluted")).toBe(false);
  expect(hasOwn(Object.prototype, "kept")).toBe(false);
  expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
}

describe("parsing never pollutes a prototype and yields ordinary objects", () => {
  it.each(POLLUTION_ROWS)(
    "control (already satisfied): schema parse of %s at %s stays ordinary through JSON and structuredClone, no pollution",
    (_label, _level, schema, template, path) => {
      const result = schema.safeParse(fill(template, '"FutureGseKey":1'));
      expect(result.success).toBe(true);
      expectOrdinaryAndClean(result.data, path);
    },
  );

  it.fails.each(POLLUTION_ROWS)(
    "parseWithFindings of %s at %s stays ordinary through JSON and structuredClone, no pollution (M1-01)",
    (_label, _level, schema, template, path) => {
      const { value } = parseWithFindings(schema, fill(template, '"FutureGseKey":1'));
      expectOrdinaryAndClean(value, path);
    },
  );
});

// ---------------------------------------------------------------------------
// __proto__ is dropped and reported at every depth (ADR-0011, second amendment)
// ---------------------------------------------------------------------------

/** An own `__proto__` plus a sibling key that must survive. */
const P = '"__proto__":{"kept":true},"sibling":{"kept":true}';

/**
 * `[title, schema, JSON input, path to the object holding __proto__]`.
 * The reported path is that object's path plus `__proto__`, array indices as numbers.
 */
type DepthRow = [string, ZodType, string, (string | number)[]];

const DEPTH_ROWS: DepthRow[] = [
  [
    "an unknown MetaData key (MetaData.FutureGseKey)",
    SequenceSchema,
    `{"MetaData":{"FutureGseKey":{${P}}},"Versions":{}}`,
    ["MetaData", "FutureGseKey"],
  ],
  [
    "an unknown-typed MetaData field (MetaData.TOC)",
    SequenceSchema,
    `{"MetaData":{"TOC":{${P}}},"Versions":{}}`,
    ["MetaData", "TOC"],
  ],
  [
    "an unknown-typed MetaData field (MetaData.EnforceCompatability)",
    SequenceSchema,
    `{"MetaData":{"EnforceCompatability":{${P}}},"Versions":{}}`,
    ["MetaData", "EnforceCompatability"],
  ],
  [
    "an unknown-typed MetaData field (MetaData.ManualIntervention)",
    SequenceSchema,
    `{"MetaData":{"ManualIntervention":{${P}}},"Versions":{}}`,
    ["MetaData", "ManualIntervention"],
  ],
  [
    "a record-keyed field (MetaData.Talents)",
    SequenceSchema,
    `{"MetaData":{"Talents":{${P}}},"Versions":{}}`,
    ["MetaData", "Talents"],
  ],
  [
    "an array inside an unknown-typed field (Versions.1.KeyPress.0)",
    SequenceSchema,
    `{"MetaData":{},"Versions":{"1":{"KeyPress":[{${P}}]}}}`,
    ["Versions", "1", "KeyPress", 0],
  ],
  [
    "an array inside an unknown-typed field (Versions.1.KeyRelease.0)",
    SequenceSchema,
    `{"MetaData":{},"Versions":{"1":{"KeyRelease":[{${P}}]}}}`,
    ["Versions", "1", "KeyRelease", 0],
  ],
  [
    "an unknown-typed Sequence field (WeakAuras)",
    SequenceSchema,
    `{"MetaData":{},"Versions":{},"WeakAuras":{${P}}}`,
    ["WeakAuras"],
  ],
  [
    "an unknown block's catch-all value (Payload)",
    BlockSchema,
    `{"Type":"Conditional","Payload":{${P}}}`,
    ["Payload"],
  ],
  [
    "three levels into an unknown subtree (MetaData.FutureGseKey.deep.0.deeper)",
    SequenceSchema,
    `{"MetaData":{"FutureGseKey":{"deep":[{"deeper":{${P}}}]}},"Versions":{}}`,
    ["MetaData", "FutureGseKey", "deep", 0, "deeper"],
  ],
];

/** Every own `__proto__` in `root`, and every non-array object whose prototype is not `Object.prototype`. */
function walkModel(root: unknown): { protoPaths: string[]; extraordinary: string[] } {
  const protoPaths: string[] = [];
  const extraordinary: string[] = [];
  const seen = new Set<object>();
  const walk = (node: unknown, path: (string | number)[]): void => {
    if (node === null || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    const isArray = Array.isArray(node);
    if (!isArray && Object.getPrototypeOf(node) !== Object.prototype) {
      extraordinary.push(path.map(String).join("."));
    }
    for (const name of Object.getOwnPropertyNames(node)) {
      if (name === "__proto__") {
        protoPaths.push(dotted(path, "__proto__"));
        continue;
      }
      if (isArray && name === "length") continue;
      const value: unknown = Object.getOwnPropertyDescriptor(node, name)?.value;
      walk(value, [...path, isArray ? Number(name) : name]);
    }
  };
  walk(root, []);
  return { protoPaths: protoPaths.sort(), extraordinary };
}

/** One Sequence carrying `__proto__` at every structural level and every depth above. */
const EVERYWHERE_JSON = `{${P},
  "MetaData":{${P},
    "FutureGseKey":{${P},"deep":[{"deeper":{${P}}}]},
    "TOC":{${P}},"EnforceCompatability":{${P}},"ManualIntervention":{${P}},
    "Talents":{${P}},"Dependencies":{"Variables":["A"],${P}}},
  "Versions":{"1":{${P},
    "InbuiltVariables":{"Combat":false,${P}},
    "KeyPress":[{${P}}],"KeyRelease":[{${P}}],
    "Actions":[
      {"Type":"Action","type":"macro","macro":"/cast 1",${P}},
      {"Type":"Conditional","Payload":{${P}},${P}},
      {"1":{"Type":"Action","type":"macro","macro":"/cast 2",${P}},"Type":"Loop",${P}},
      {"1":[{"Type":"Pause","Clicks":2,${P}}],"Type":"If",${P}}
    ]}},
  "WeakAuras":{${P}}}`;

/** Hand-written: where each `__proto__` in EVERYWHERE_JSON sits. */
const EVERYWHERE_PATHS = [
  "__proto__",
  "MetaData.__proto__",
  "MetaData.FutureGseKey.__proto__",
  "MetaData.FutureGseKey.deep.0.deeper.__proto__",
  "MetaData.TOC.__proto__",
  "MetaData.EnforceCompatability.__proto__",
  "MetaData.ManualIntervention.__proto__",
  "MetaData.Talents.__proto__",
  "MetaData.Dependencies.__proto__",
  "Versions.1.__proto__",
  "Versions.1.InbuiltVariables.__proto__",
  "Versions.1.KeyPress.0.__proto__",
  "Versions.1.KeyRelease.0.__proto__",
  "Versions.1.Actions.0.__proto__",
  "Versions.1.Actions.1.__proto__",
  "Versions.1.Actions.1.Payload.__proto__",
  "Versions.1.Actions.2.__proto__",
  "Versions.1.Actions.2.1.__proto__",
  "Versions.1.Actions.3.__proto__",
  "Versions.1.Actions.3.1.0.__proto__",
  "WeakAuras.__proto__",
];

describe("__proto__ is dropped and reported at every depth (ADR-0011)", () => {
  it.each(DEPTH_ROWS)(
    "control (already satisfied): the input for %s carries an own __proto__ and parses with the plain schema",
    (_title, schema, json, path) => {
      const input: unknown = JSON.parse(json);
      expect(hasOwn(at(input, path), "__proto__")).toBe(true);
      expect(schema.safeParse(input).success).toBe(true);
    },
  );

  it.fails.each(DEPTH_ROWS)(
    "parseWithFindings drops __proto__ in %s, keeps the sibling, and reports W_PROTO_KEY_DROPPED at the exact path (M1-01)",
    (_title, schema, json, path) => {
      const { value, findings } = parseWithFindings(schema, JSON.parse(json));
      const level = at(value, path);
      expect(hasOwn(level, "__proto__")).toBe(false);
      expect(Object.getPrototypeOf(level)).toBe(Object.prototype);
      expect("kept" in level).toBe(false);
      expect(level["sibling"]).toEqual({ kept: true });
      expect(findings).toContainEqual(
        expect.objectContaining({
          ruleId: "W_PROTO_KEY_DROPPED",
          severity: "warning",
          path: dotted(path, "__proto__"),
        }),
      );
    },
  );

  it("control (already satisfied): the walker finds every hand-listed __proto__ in the input, and the plain schema accepts it", () => {
    const input: unknown = JSON.parse(EVERYWHERE_JSON);
    const walked = walkModel(input);
    expect(walked.protoPaths).toEqual([...EVERYWHERE_PATHS].sort());
    expect(walked.extraordinary).toEqual([]);
    expect(SequenceSchema.safeParse(input).success).toBe(true);
  });

  it.fails(
    "parseWithFindings leaves no own __proto__ anywhere in value, only ordinary objects, and reports every drop (M1-01)",
    () => {
      const { value, findings } = parseWithFindings(SequenceSchema, JSON.parse(EVERYWHERE_JSON));
      const walked = walkModel(value);
      expect(walked.protoPaths).toEqual([]);
      expect(walked.extraordinary).toEqual([]);
      const reported = findings
        .filter((finding) => finding.ruleId === "W_PROTO_KEY_DROPPED")
        .map((finding) => finding.path);
      expect(new Set(reported)).toEqual(new Set(EVERYWHERE_PATHS));
    },
  );
});

describe("Loop children are rebuilt from parsed output, not the caller's input", () => {
  const LOOP_ROWS: [string, JsonObject, (string | number)[]][] = [
    ["Loop child", { 1: { Type: "Action", type: "macro", macro: "/cast 1" }, Type: "Loop" }, ["1"]],
    [
      "nested Loop grandchild",
      { 1: { 1: { Type: "Action", type: "macro", macro: "/cast 1" }, Type: "Loop" }, Type: "Loop" },
      ["1", "1"],
    ],
  ];

  function childIsACopy(_label: string, template: JsonObject, path: (string | number)[]): void {
    const input = structuredClone(template);
    const parsed = BlockSchema.parse(input);
    const child = at(parsed, path);
    expect(child).not.toBe(at(input, path));
    child["macro"] = "/cast 2";
    expect(at(input, path)["macro"]).toBe("/cast 1");
  }

  it("control (already satisfied): an If branch child is a copy", () => {
    childIsACopy(
      "If branch child",
      { 1: [{ Type: "Action", type: "macro", macro: "/cast 1" }], Type: "If" },
      ["1", 0],
    );
  });

  it.fails.each(LOOP_ROWS)(
    "a %s in the parsed model is a copy: mutating it leaves the input untouched (M1-01)",
    childIsACopy,
  );
});

// ---------------------------------------------------------------------------
// Name-keyed records: `__proto__` is refused (ADR-0011, amended); `constructor`
// and `prototype` are names GSE lets a player use, so they are carried.
// ---------------------------------------------------------------------------

const PROTOTYPE_WORDS = ["__proto__", "constructor", "prototype"] as const;

/** `[Collection record, a valid member of that kind as JSON]` */
const NAME_KEYED: [string, string][] = [
  ["Sequences", '{"MetaData":{},"Versions":{}}'],
  ["Variables", '{"funct":"function() return true end"}'],
  ["Macros", '{"name":"MyMacro","text":"/cast Fireball"}'],
];

const MEMBER_NAME_ROWS: [string, string, string][] = NAME_KEYED.flatMap(([record, member]) =>
  PROTOTYPE_WORDS.map((name): [string, string, string] => [record, name, member]),
);

/** Only `__proto__` is reserved: refusing `constructor`/`prototype` would refuse strings the game produced. */
const RESERVED_MEMBER_ROWS = MEMBER_NAME_ROWS.filter(([, name]) => name === "__proto__");
const GAME_LEGAL_MEMBER_ROWS = MEMBER_NAME_ROWS.filter(([, name]) => name !== "__proto__");

const collectionWith = (record: string, name: string, member: string): unknown =>
  JSON.parse(`{"${record}":{${JSON.stringify(name)}:${member}},"ElementCount":1}`);

const prototypeSnapshot = (): string[] => Object.getOwnPropertyNames(Object.prototype).sort();

/** The member is an own data property of an ordinary object, value intact. */
function expectMemberSurvives(value: unknown, record: string, name: string, member: string): void {
  expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
  const members = at(value, [record]);
  expect(Object.getPrototypeOf(members)).toBe(Object.prototype);
  expect(hasOwn(members, name)).toBe(true);
  expect(Object.getOwnPropertyDescriptor(members, name)?.value).toEqual(JSON.parse(member));
}

describe("name-keyed records: __proto__ is refused, constructor and prototype are carried", () => {
  it.each(MEMBER_NAME_ROWS)(
    "control (already satisfied): the %s input really carries an own member named %s, and an ordinary name parses",
    (record, name, member) => {
      expect(hasOwn(at(collectionWith(record, name, member), [record]), name)).toBe(true);
      expect(CollectionSchema.safeParse(collectionWith(record, "Ret", member)).success).toBe(true);
    },
  );

  it.fails.each(RESERVED_MEMBER_ROWS)(
    "a Collection %s member named %s is refused with E_RESERVED_NAME naming the member (M1-01)",
    (record, name, member) => {
      let thrown: unknown;
      try {
        parseWithFindings(CollectionSchema, collectionWith(record, name, member));
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(ReservedNameError);
      expect(thrown).toMatchObject({ ruleId: "E_RESERVED_NAME", path: `${record}.${name}` });
    },
  );

  it.each(GAME_LEGAL_MEMBER_ROWS)(
    "control (already satisfied): CollectionSchema.safeParse carries a %s member named %s as an own data property, Object.prototype unchanged",
    (record, name, member) => {
      const before = prototypeSnapshot();
      const result = CollectionSchema.safeParse(collectionWith(record, name, member));
      expect(result.success).toBe(true);
      expectMemberSurvives(result.data, record, name, member);
      expectMemberSurvives(JSON.parse(JSON.stringify(result.data)), record, name, member);
      expect(prototypeSnapshot()).toEqual(before);
      expect(Object.prototype.constructor).toBe(Object);
    },
  );

  it.fails.each(GAME_LEGAL_MEMBER_ROWS)(
    "parseWithFindings carries a %s member named %s as an own data property, no E_RESERVED_NAME, Object.prototype unchanged (M1-01)",
    (record, name, member) => {
      const before = prototypeSnapshot();
      const { value, findings } = parseWithFindings(
        CollectionSchema,
        collectionWith(record, name, member),
      );
      expectMemberSurvives(value, record, name, member);
      expect(findings.filter((finding) => finding.ruleId === "E_RESERVED_NAME")).toEqual([]);
      expect(prototypeSnapshot()).toEqual(before);
      expect(Object.prototype.constructor).toBe(Object);
    },
  );

  it("control (already satisfied): the Versions input carries an own __proto__ key and Versions 1 parses", () => {
    const input = JSON.parse('{"MetaData":{},"Versions":{"__proto__":{}}}') as unknown;
    expect(hasOwn(at(input, ["Versions"]), "__proto__")).toBe(true);
    expect(SequenceSchema.safeParse({ MetaData: {}, Versions: { 1: {} } }).success).toBe(true);
  });

  it.each(["constructor", "prototype"])(
    "control (already satisfied): Versions key %s is refused at Versions.<key>",
    (key) => {
      const { success, paths } = pathsOf(
        SequenceSchema,
        JSON.parse(`{"MetaData":{},"Versions":{"${key}":{}}}`),
      );
      expect(success).toBe(false);
      expect(paths).toContain(`Versions.${key}`);
    },
  );

  it.fails("Versions key __proto__ is refused with an issue at Versions.__proto__ (M1-01)", () => {
    const { success, paths } = pathsOf(
      SequenceSchema,
      JSON.parse('{"MetaData":{},"Versions":{"__proto__":{}}}'),
    );
    expect(success).toBe(false);
    expect(paths).toContain("Versions.__proto__");
  });
});

// ---------------------------------------------------------------------------
// Documented shapes parse (controls pinning §2–§4)
// ---------------------------------------------------------------------------

const DOCUMENTED: [string, ZodType, unknown][] = [
  [
    "§4.1 Variable with every documented field",
    VariableSchema,
    {
      funct: "function()\n    return true\nend",
      comments: "",
      Author: "Name@Realm",
      name: "VarName",
      objectType: "VARIABLE",
      LastUpdated: "20260913120000",
      Dependencies: { Variables: ["Other"] },
      eventEnabled: true,
      eventNames: ["PLAYER_REGEN_ENABLED", "PLAYER_TARGET_CHANGED"],
      PlatformID: "abc123",
    },
  ],
  [
    "§4.2 Macro with every documented field",
    MacroSchema,
    {
      name: "MyMacro",
      icon: 134400,
      text: "/cast Fireball",
      value: 7,
      managedMacro: "/cast 133",
      Managed: true,
      Author: "Name@Realm",
      comments: "…",
      LastUpdated: "20260913120000",
      category: "p",
      objectType: "MACRO",
    },
  ],
  [
    "§3 Collection with all three member kinds",
    CollectionSchema,
    {
      Sequences: {
        Ret: {
          MetaData: { Name: "Ret", SpecID: 70, GSEVersion: 3310 },
          Versions: { 1: { Actions: [{ Type: "Action", type: "macro", macro: "/cast 85256" }] } },
          WeakAuras: {},
        },
      },
      Variables: { VarName: { funct: "function() return true end", objectType: "VARIABLE" } },
      Macros: { MyMacro: { name: "MyMacro", text: "/cast Fireball", objectType: "MACRO" } },
      ElementCount: 3,
    },
  ],
  [
    "§2.1 MetaData with every documented field",
    MetaDataSchema,
    {
      Name: "Ret",
      Author: "Name@Realm",
      SpecID: 70,
      Default: 1,
      GSEVersion: 3310,
      Help: "|cFFFFFFFFhelp|r",
      Notes: "# Notes",
      Helplink: "https://discord.gg/gseunited",
      Disabled: false,
      DisableEditor: false,
      Checksum: "0123abcd",
      Dependencies: { Variables: ["A"], Sequences: ["B"], Macros: ["C"] },
      LastUpdated: "20260913120000",
      OriginKey: "Ret|Name@Realm",
      PlatformID: "p1",
      noExport: false,
      TOC: 120100,
      EnforceCompatability: false,
      ManualIntervention: false,
      Talents: "legacy",
      Scenario: 1,
      Arena: 2,
      PVP: 2,
      Raid: 1,
      Mythic: 1,
      MythicPlus: 3,
      Heroic: 1,
      Dungeon: 3,
      Timewalking: 1,
      Party: 1,
    },
  ],
  ["§2.1 MetaData with legacy Talents as a table", MetaDataSchema, { Talents: { 1: "legacy" } }],
  [
    "§2.2 Version with KeyPress and KeyRelease",
    VersionSchema,
    {
      Actions: [{ Type: "Action", type: "macro", macro: "/cast 34026" }],
      InbuiltVariables: { Combat: false },
      Label: "Default",
      StepFunction: "Priority",
      KeyPress: ["/startattack"],
      KeyRelease: ["/petattack"],
    },
  ],
  ["§2.3 Pause with MS 3000", BlockSchema, { Type: "Pause", MS: 3000 }],
  ["§2.3 Pause with MS ~~GCD~~", BlockSchema, { Type: "Pause", MS: "~~GCD~~" }],
  ["§2.3 Pause with MS GCD", BlockSchema, { Type: "Pause", MS: "GCD" }],
  [
    "§2.3 pet Action",
    BlockSchema,
    { Type: "Action", type: "pet", action: "Attack", unit: "target" },
  ],
  ["§2.3 toy Action", BlockSchema, { Type: "Action", type: "toy", toy: 54452 }],
  [
    "§2.3 Repeat with the legacy Repeat key",
    BlockSchema,
    { Type: "Repeat", type: "macro", macro: "/cast 34026", Repeat: 3 },
  ],
];

describe("documented shapes parse and serialise unchanged", () => {
  it.each(DOCUMENTED)("control (already satisfied): %s", (_label, schema, value) => {
    const result = schema.safeParse(value);
    expect(result.success).toBe(true);
    expect(JSON.parse(JSON.stringify(result.data))).toEqual(value);
  });
});

// ---------------------------------------------------------------------------
// The block union discriminates on `Type`: a malformed known block fails for
// its own schema's reason, at the offending field.
// ---------------------------------------------------------------------------

/** `[block, dotted path the failure must be reported at, input]` */
const MALFORMED: [string, string, unknown][] = [
  ["Pause block with non-numeric Clicks", "Clicks", { Type: "Pause", Clicks: "three" }],
  ["If block without its true branch", "1", { Type: "If", Variable: "=GSE.V.MyVariable()" }],
  ["Action block with non-string macro", "macro", { Type: "Action", type: "macro", macro: 5 }],
  [
    "Repeat block with boolean Interval",
    "Interval",
    { Type: "Repeat", type: "macro", macro: "/cast 34026", Interval: true },
  ],
  ["Loop block with a table Repeat", "Repeat", { Type: "Loop", Repeat: {} }],
  ["Embed block with numeric Sequence", "Sequence", { Type: "Embed", Sequence: 1 }],
  [
    "Loop child Pause with non-numeric Clicks",
    "1.Clicks",
    { 1: { Type: "Pause", Clicks: "x" }, Type: "Loop" },
  ],
  [
    "If true-branch Pause with non-numeric Clicks",
    "1.0.Clicks",
    { 1: [{ Type: "Pause", Clicks: "x" }], Type: "If" },
  ],
];

describe("block union discriminates on Type", () => {
  it.each(MALFORMED)("control (already satisfied): a %s is rejected", (_block, _field, input) => {
    expect(BlockSchema.safeParse(input).success).toBe(false);
  });

  it.fails.each(MALFORMED)(
    "a %s reports its failure at %s, never at a valid Type (M1-01)",
    (_block, field, input) => {
      const { success, paths } = pathsOf(BlockSchema, input);
      expect(success).toBe(false);
      expect(paths).toContain(field);
      // Every Type in these inputs is valid; blaming it means a plain union, not a discriminator.
      expect(paths.filter((path) => path === "Type" || path.endsWith(".Type"))).toEqual([]);
    },
  );
});

// ---------------------------------------------------------------------------
// MetaData context keys (and Default) hold version numbers
// ---------------------------------------------------------------------------

/** `docs/GSE_FORMAT.md` §2.1, `Storage.lua:1218 contextVersionPriority`, plus `Default`. */
const VERSION_ROUTE_KEYS = [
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
] as const;

/** A version number is a non-negative integer: never fractional, never negative. */
const NOT_VERSION_NUMBERS = [1.5, -1] as const;

const ROUTE_ROWS: [string, number][] = VERSION_ROUTE_KEYS.flatMap((key) =>
  NOT_VERSION_NUMBERS.map((value): [string, number] => [key, value]),
);

describe("MetaData context keys are typed as version numbers", () => {
  it.each(VERSION_ROUTE_KEYS)(
    "control (already satisfied): MetaData.%s accepts version numbers 1 and 3",
    (key) => {
      expect(MetaDataSchema.safeParse({ [key]: 1 }).success).toBe(true);
      expect(MetaDataSchema.safeParse({ [key]: 3 }).success).toBe(true);
    },
  );

  it.fails.each(ROUTE_ROWS)(
    "MetaData.%s rejects %o as a version number, reported at that key (M1-01)",
    (key, value) => {
      const { success, paths } = pathsOf(MetaDataSchema, { [key]: value });
      expect(success).toBe(false);
      expect(paths).toContain(key);
    },
  );
});

// ---------------------------------------------------------------------------
// SpecID: 0, a class id 1–13, or one of the 40 spec ids — else E_SPECID_INVALID
// ---------------------------------------------------------------------------

/** `docs/GSE_FORMAT.md` §5, transcribed by hand. */
const CLASS_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
const SPEC_IDS = [
  62, 63, 64, 65, 66, 70, 71, 72, 73, 102, 103, 104, 105, 250, 251, 252, 253, 254, 255, 256, 257,
  258, 259, 260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270, 577, 581, 1480, 1467, 1468, 1473,
];

/** Boundaries at −1/+1 around 0, 13 and each spec-id run, plus non-integers and strings. */
const INVALID_SPEC_IDS: unknown[] = [
  -1,
  14,
  61,
  67,
  69,
  74,
  101,
  106,
  249,
  271,
  576,
  578,
  580,
  582,
  1466,
  1469,
  1472,
  1474,
  1479,
  1481,
  0.5,
  13.5,
  70.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  "70",
  "0",
  // Absent and nil SpecID are invalid too (conductor ruling on M1-01T, 2026-09-13).
  undefined,
  null,
];

/** The schema carries any SpecID; `E_SPECID_INVALID` is never a schema rejection. */
/**
 * `[schema name, input, schema]`. The schema object is last on purpose: a
 * test-title placeholder must never format a Zod schema (deep, cyclic — it
 * exhausts the heap).
 */
const SCHEMA_CARRIES_SPEC_ID: [string, unknown, ZodType][] = [
  ["MetaDataSchema", { SpecID: 99999 }, MetaDataSchema],
  ["MetaDataSchema", { SpecID: 1500 }, MetaDataSchema],
  ["MetaDataSchema", { Name: "no SpecID" }, MetaDataSchema],
  ["SequenceSchema", { MetaData: { SpecID: 99999 }, Versions: {} }, SequenceSchema],
  ["SequenceSchema", { MetaData: { SpecID: 1500 }, Versions: {} }, SequenceSchema],
  ["SequenceSchema", { MetaData: { Name: "no SpecID" }, Versions: {} }, SequenceSchema],
];

describe("SpecID identity (E_SPECID_INVALID)", () => {
  it("control (already satisfied): the transcribed table has 40 distinct spec ids", () => {
    expect(new Set(SPEC_IDS).size).toBe(40);
    for (const id of CLASS_IDS) expect(SPEC_IDS).not.toContain(id);
  });

  it.each(SCHEMA_CARRIES_SPEC_ID)(
    "control (already satisfied): %s accepts %o unchanged — the schema never rejects a SpecID",
    (_name, value, schema) => {
      const result = schema.safeParse(value);
      expect(result.success).toBe(true);
      expect(JSON.parse(JSON.stringify(result.data))).toEqual(value);
    },
  );

  it.fails.each([0, ...CLASS_IDS, ...SPEC_IDS])(
    "checkSpecId accepts SpecID %o (M1-01)",
    (specId) => {
      expect(checkSpecId(specId)).toBeNull();
    },
  );

  it.fails.each(INVALID_SPEC_IDS)(
    "checkSpecId rejects SpecID %o with E_SPECID_INVALID naming the value (M1-01)",
    (specId) => {
      const finding = checkSpecId(specId);
      expect(finding).not.toBeNull();
      expect(finding).toMatchObject({ ruleId: "E_SPECID_INVALID", severity: "error" });
      expect(finding?.message).toContain(String(specId));
    },
  );
});
