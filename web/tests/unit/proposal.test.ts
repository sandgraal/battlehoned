import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import schema from "../../fixtures/proposal/proposal.schema.json";
import coachRow from "../../fixtures/keybinds/constructed/binds-coach.json";
import bindsRow from "../../fixtures/keybinds/constructed/binds-list.json";
import checkRow from "../../fixtures/keybinds/constructed/macros-check.json";
import macrosRow from "../../fixtures/keybinds/constructed/macros-list.json";
import m11Coach from "../../fixtures/reports/binds-coach.json";
import m11Binds from "../../fixtures/reports/binds-list.json";
import { characterFolder, coachView, keyRows, macroViews, unusedView } from "@/lib/keybinds";
import {
  applyCommands,
  changeProblem,
  commandUnknown,
  copyKeys,
  proposalDocument,
  proposalFileName,
  proposalProblems,
  proposalToml,
  swapChanges,
  tomlString,
  withChange,
  type Change,
} from "@/lib/proposal";
import { readReport, type ReportBodies } from "@/lib/reports";

// The Keybinds page's proposal file (M26-13). Each scenario below is built
// from the constructed keybinds fixtures through the page's own functions,
// checked against the JSON Schema that lab/core/tests/test_web_proposal_m26_13.py
// generates from the Python format, and compared with its file under
// web/fixtures/proposal/. That Python test then reads each file with the
// real validator (`wowlab_core.proposal.validate`). WEB_WRITE_PROPOSALS=1
// rewrites the files after a deliberate change.

const DIR = fileURLToPath(new URL("../../fixtures/proposal/", import.meta.url));

function body<K extends keyof ReportBodies>(kind: K, raw: unknown): ReportBodies[K] {
  const b = readReport(kind as never, raw) as ReportBodies[K] | null;
  if (!b) throw new Error(`the ${kind} fixture is not its kind's shape`);
  return b;
}
const binds = body("binds list", bindsRow.body);
const coach = body("binds coach", coachRow.body);
const macros = body("macros list", macrosRow.body);
const check = body("macros check", checkRow.body);
const rows = keyRows(binds, coach);
const folder = characterFolder(binds);

// ─── a JSON Schema check, for the keywords Pydantic's schema uses ───────────

type Schema = Record<string, unknown>;

function resolve(s: Schema, root: Schema): Schema {
  const ref = s.$ref;
  if (typeof ref !== "string") return s;
  const name = ref.replace(/^#\/\$defs\//, "");
  const defs = root.$defs as Record<string, Schema>;
  const found = defs[name];
  if (!found) throw new Error(`unknown $ref ${ref}`);
  return resolve(found, root);
}

const KNOWN = new Set([
  "$ref", "$defs", "$comment", "title", "description", "type", "properties", "required",
  "additionalProperties", "items", "minItems", "maxItems", "const", "enum", "oneOf", "discriminator",
]);

/** Every way `value` breaks `schema`, as "path: why"; empty when it fits. */
function validate(value: unknown, schema: Schema, root: Schema = schema, path = "$"): string[] {
  const s = resolve(schema, root);
  for (const k of Object.keys(s)) if (!KNOWN.has(k)) return [`${path}: the check does not know the keyword ${k}`];
  const out: string[] = [];
  if (s.type === "string" && typeof value !== "string") return [`${path}: not a string`];
  if (s.type === "array" && !Array.isArray(value)) return [`${path}: not an array`];
  if (s.type === "object" && (typeof value !== "object" || value === null || Array.isArray(value))) return [`${path}: not an object`];
  if ("const" in s && value !== s.const) out.push(`${path}: not ${JSON.stringify(s.const)}`);
  if (Array.isArray(s.enum) && !s.enum.includes(value)) out.push(`${path}: not one of ${JSON.stringify(s.enum)}`);
  if (Array.isArray(value)) {
    if (typeof s.minItems === "number" && value.length < s.minItems) out.push(`${path}: fewer than ${s.minItems} items`);
    if (typeof s.maxItems === "number" && value.length > s.maxItems) out.push(`${path}: more than ${s.maxItems} items`);
    if (s.items) value.forEach((v, i) => out.push(...validate(v, s.items as Schema, root, `${path}[${i}]`)));
  }
  if (s.type === "object") {
    const obj = value as Record<string, unknown>;
    const props = (s.properties ?? {}) as Record<string, Schema>;
    for (const r of (s.required ?? []) as string[]) if (!(r in obj)) out.push(`${path}: missing ${r}`);
    for (const [k, v] of Object.entries(obj)) {
      const p = props[k];
      if (p) out.push(...validate(v, p, root, `${path}.${k}`));
      else if (s.additionalProperties === false) out.push(`${path}: unknown ${k}`);
    }
  }
  if (Array.isArray(s.oneOf)) {
    const fits = (s.oneOf as Schema[]).filter((o) => validate(value, o, root, path).length === 0);
    if (fits.length !== 1) out.push(`${path}: fits ${fits.length} of oneOf, not exactly one`);
  }
  return out;
}

// ─── the scenarios ──────────────────────────────────────────────────────────

function row(key: string) {
  const r = rows.get(key);
  if (!r) throw new Error(`no key ${key} in the fixture`);
  return { key, command: r.command };
}

function swap(changes: Change[], a: string, b: string): Change[] {
  const next = swapChanges(changes, row(a), row(b));
  if (!next) throw new Error(`cannot swap ${a} and ${b}`);
  return next;
}

function allFixes(changes: Change[]): Change[] {
  let out = changes;
  for (const s of coachView(coach).sections) {
    for (const item of s.items) if (item.fix?.usable) for (const c of item.fix.changes) out = withChange(out, c);
  }
  return out;
}

function macro(name: string) {
  const m = macroViews(macros, check).find((x) => x.name === name);
  if (!m?.body) throw new Error(`no macro ${name}`);
  return m;
}

function macroEdits(changes: Change[]): Change[] {
  const fear = macro("Fear");
  let out = withChange(changes, {
    op: "macro set",
    scope: fear.scope,
    id: fear.id,
    name: fear.name,
    body: `${fear.body ?? ""}\n/say Fear on "%t"`,
  });
  out = withChange(out, { op: "macro add", scope: "character", name: "Bolt", body: '#showtooltip\n/cast Shadow Bolt\n/say "Bolt!" \\o/' });
  const dance = unusedView(check).macros.find((m) => m.name === "Dance");
  if (!dance) throw new Error("no Dance on no bar");
  return withChange(out, { op: "macro remove", scope: dance.scope, id: dance.id, name: dance.name });
}

const SCENARIOS: Record<string, () => Change[]> = {
  "swap-keys.toml": () => swap([], "Q", "E"),
  "coach-fixes.toml": () => allFixes([]),
  "macros.toml": () => macroEdits([]),
  "everything.toml": () => {
    let c = swap([], "Q", "E");
    c = withChange(c, { op: "bind", key: "SHIFT-2", command: "ACTIONBUTTON7" });
    c = withChange(c, { op: "unbind", key: "NUMPADPLUS" });
    c = allFixes(c);
    return macroEdits(c);
  },
};

describe("the proposal file", () => {
  it("names the character folder the reports are of", () => {
    expect(folder).toBe("Sandgraal-Rizzen");
    expect(proposalFileName("Sandgraal-Rizzen")).toBe("Sandgraal-Rizzen-keybinds.toml");
    expect(proposalFileName("Zoë-Rizzen")).toBe("Zoe-Rizzen-keybinds.toml");
    expect(proposalFileName("\u202e/..")).toBe("character-keybinds.toml");
  });

  for (const [file, make] of Object.entries(SCENARIOS)) {
    it(`${file}: fits the schema, has no problem, and is the committed file`, () => {
      if (!folder) throw new Error("no folder");
      const changes = make();
      expect(proposalProblems(folder, changes)).toEqual([]);
      const doc = proposalDocument(folder, changes);
      expect(validate(doc, schema as Schema)).toEqual([]);
      const text = proposalToml(doc);
      if (process.env.WEB_WRITE_PROPOSALS === "1") writeFileSync(`${DIR}${file}`, text);
      expect(readFileSync(`${DIR}${file}`, "utf8")).toBe(text);
    });
  }

  it("the schema check refuses what the format refuses", () => {
    const ok = proposalDocument("A-B", [{ op: "unbind", key: "Q" }]);
    expect(validate(ok, schema as Schema)).toEqual([]);
    const bad: unknown[] = [
      { character: "A-B", change: [] },
      { character: "A-B", change: [{ op: "unbind", key: "Q", command: "X" }] },
      { character: "A-B", change: [{ op: "bind", key: "Q" }] },
      { character: "A-B", change: [{ op: "jump", key: "Q" }] },
      { character: "A-B", change: [{ op: "macro remove", scope: "guild", id: "01" }] },
      { change: [{ op: "unbind", key: "Q" }] },
      { ...ok, extra: "x" },
    ];
    for (const b of bad) expect(validate(b, schema as Schema), JSON.stringify(b)).not.toEqual([]);
  });

  it("picks the command that applies it, naming the character", () => {
    expect(applyCommands(SCENARIOS["swap-keys.toml"]?.() ?? [], "f.toml", "1/Sandgraal-Rizzen")).toEqual({
      check: "uv run wowlab char proposal --file f.toml --character 1/Sandgraal-Rizzen",
      apply: "uv run wowlab binds coach --apply f.toml --character 1/Sandgraal-Rizzen",
      powershell: {
        check: "uv run wowlab char proposal --file f.toml --character '1/Sandgraal-Rizzen'",
        apply: "uv run wowlab binds coach --apply f.toml --character '1/Sandgraal-Rizzen'",
      },
    });
    expect(applyCommands(SCENARIOS["macros.toml"]?.() ?? [], "f.toml", "1/Sandgraal-Rizzen")?.apply).toBe(
      "uv run wowlab macros fix --apply f.toml --character 1/Sandgraal-Rizzen",
    );
    expect(applyCommands([], "f.toml", "Some Realm/Zoë")?.check).toBe("uv run wowlab char proposal --file f.toml --character 'Some Realm/Zoë'");
    expect(applyCommands([], "f.toml", "1/Zoë-Rizzen")?.check).toBe("uv run wowlab char proposal --file f.toml --character 1/Zoë-Rizzen");
    for (const bad of [null, "", "a\u202eb", "a'b", "-x", 'a"b', "a\u2019b", "a\u201cb", "a$b", "a`b", "a;b", "a\nb"]) expect(applyCommands([], "f.toml", bad)).toBeNull();
  });
});

describe("copying another character's keys", () => {
  const mine = new Map<string, { command: string | null }>([
    ["Q", { command: "MULTIACTIONBAR1BUTTON1" }],
    ["E", { command: "MULTIACTIONBAR1BUTTON3" }],
    ["BUTTON4", { command: "SPELL Fear" }],
    ["1", { command: "ACTIONBUTTON1" }],
  ]);
  mine.set("SPACE", { command: "JUMP" });

  it("binds each key they name to their command, and leaves the rest", () => {
    const r = copyKeys([], mine, [
      { key: "Q", action: "MULTIACTIONBAR1BUTTON3" }, // changed
      { key: "E", action: "MULTIACTIONBAR1BUTTON3" }, // already so
      { key: "BUTTON4", action: "JUMP" }, // a spell bound straight here: kept
      { key: "G", action: "QUESTIE_TOGGLE" }, // a command this character has no key for: left
      { key: "H", action: "SPELL Fear" }, // bound straight to a spell there: left
      { key: "1", action: "NONE" }, // cleared there: unbound here
      { key: "q", action: "JUMP" }, // not a key name a proposal may name: left
      { key: "T", action: "ACTIONBUTTON9" }, // a bar button no key here holds: the record lists no such command
    ]);
    expect(r.changes).toEqual([
      { op: "bind", key: "Q", command: "MULTIACTIONBAR1BUTTON3" },
      { op: "unbind", key: "1" },
    ]);
    expect([r.made, r.left, r.kept]).toEqual([2, 4, 1]);
  });

  it("copies the constructed layout onto the real one as a proposal the schema accepts", () => {
    const realBinds = readReport("binds list", m11Binds.body) as ReportBodies["binds list"];
    const realCoach = readReport("binds coach", m11Coach.body) as ReportBodies["binds coach"];
    const real = keyRows(realBinds, realCoach);
    const r = copyKeys([], real, binds.bindings);
    expect(r.made).toBeGreaterThan(0);
    // ITEMTREE_OPEN is on ALT-I there, and on I here.
    expect(r.changes).toEqual([{ op: "bind", key: "I", command: "ITEMTREE_OPEN" }]);
    // Movement and the bar buttons no key there holds: left.
    expect(r.left).toBeGreaterThan(10);
    const folder = "Sandgraal-Rizzen";
    expect(validate(proposalDocument(folder, r.changes), schema as Schema)).toEqual([]);
    expect(proposalProblems(folder, r.changes)).toEqual([]);
  });
});

describe("edits", () => {
  it("a later change to a key replaces the earlier one", () => {
    let c = withChange([], { op: "bind", key: "Q", command: "JUMP" });
    c = withChange(c, { op: "unbind", key: "Q" });
    expect(c).toEqual([{ op: "unbind", key: "Q" }]);
  });

  it("a swap with an empty key binds one and unbinds the other", () => {
    expect(swapChanges([], { key: "Q", command: "JUMP" }, { key: "G", command: null })).toEqual([
      { op: "unbind", key: "Q" },
      { op: "bind", key: "G", command: "JUMP" },
    ]);
    // A key bound straight to a spell cannot be bound elsewhere by a proposal.
    expect(swapChanges([], { key: "Q", command: "JUMP" }, { key: "BUTTON4", command: "SPELL Fear" })).toBeNull();
    expect(swapChanges([], { key: "Q", command: null }, { key: "G", command: null })).toBeNull();
  });

  it("never swaps a key whose command is not synced (the real fixture's 1, Corruption)", () => {
    const realBinds = readReport("binds list", m11Binds.body) as ReportBodies["binds list"];
    const realCoach = readReport("binds coach", m11Coach.body) as ReportBodies["binds coach"];
    const real = keyRows(realBinds, realCoach);
    const one = real.get("1");
    const q = real.get("Q");
    expect(one?.what).toBe("Corruption");
    expect(one?.command).toBeNull();
    const k1 = { key: "1", command: one?.command ?? null, known: one?.command !== null };
    const kq = { key: "Q", command: q?.command ?? null, known: true };
    expect(commandUnknown(k1, [])).toBe(true);
    expect(swapChanges([], kq, k1)).toBeNull();
    expect(swapChanges([], k1, kq)).toBeNull();
    // Once the player binds it themselves, it is known.
    const bound: Change[] = [{ op: "bind", key: "1", command: "MULTIACTIONBAR1BUTTON2" }];
    expect(commandUnknown(k1, bound)).toBe(false);
    expect(swapChanges(bound, kq, k1)).not.toBeNull();
    // A copy never overwrites it either.
    const r = copyKeys([], real, [{ key: "1", action: "MULTIACTIONBAR1BUTTON1" }]);
    expect(r.changes).toEqual([]);
    expect(r.kept).toBe(1);
  });

  it("refuses what the local check is sure to refuse", () => {
    expect(changeProblem({ op: "bind", key: "q", command: "JUMP" })).toMatch(/not a key name/);
    expect(changeProblem({ op: "bind", key: "Q", command: "SPELL Fear" })).toMatch(/not a binding command/);
    expect(changeProblem({ op: "macro add", scope: "character", name: "", body: "/dance" })).toMatch(/1 to 16/);
    expect(changeProblem({ op: "macro add", scope: "character", name: 'a"b', body: "/dance" })).toMatch(/control character or "/);
    expect(changeProblem({ op: "macro set", scope: "character", id: "01", name: "x", body: "/say a\u202eb" })).toMatch(/control/);
    expect(changeProblem({ op: "macro set", scope: "character", id: "01", name: "x", body: "/say a\rb" })).toMatch(/control/);
    expect(changeProblem({ op: "macro set", scope: "character", id: "01", name: "x", body: "END" })).toMatch(/END/);
    expect(changeProblem({ op: "macro set", scope: "character", id: "01", name: "x", body: "x".repeat(256) })).toMatch(/256 characters/);
    expect(changeProblem({ op: "macro set", scope: "character", id: "01", name: "x", body: "😀".repeat(255) })).toBeNull();
    expect(proposalProblems(null, [])).toHaveLength(1);
  });

  it("writes TOML strings that read back as the text", () => {
    expect(tomlString('a "b" \\ c\nd\te')).toBe('"a \\"b\\" \\\\ c\\nd\\te"');
    expect(tomlString("a\u0007\u007fb")).toBe('"a\\u0007\\u007Fb"');
    expect(tomlString("Zoë")).toBe('"Zoë"');
  });
});
