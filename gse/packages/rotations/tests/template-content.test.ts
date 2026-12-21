/**
 * Content tests for the hand-authored templates (M3-03), graded against real
 * DB2 data: `tests/fixtures/<specId>-12.1.0.69814.json`, extracted from the
 * wago.tools CSV exports by `scripts/extract_spell_fixture.py` (see the
 * fixture's `derivation` block). Nothing here reaches the network.
 *
 * These tests read each template's raw JSON rather than `TEMPLATES`, and
 * import from the modules directly rather than `src/index`, so a broken
 * template fails the tests that name what is wrong instead of failing the
 * module load.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { getClass, getSpec } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import { ID_ARGUMENT, macroArguments } from "../src/macro";
import {
  FLOOR_REACH,
  LEVEL_CAP,
  MACRO_TEXT_LIMIT,
  MIN_TEMPLATE_LEVEL,
  parseSourceRef,
  PROVENANCE,
  type RotationTemplate,
  stubMacroLength,
  type Unlock,
} from "../src/schema";
import {
  isChoiceNode,
  LABEL_GRANTED,
  LABEL_TALENT,
  nodeRowFor,
  requiredCurrencies,
  requiredSpent,
  type SpellFixture,
  SpellFixtureSchema,
  type SpellRow,
  templateSchemaWithSpellData,
  unlockLabel,
} from "../src/spell-data";

const BUILD = "12.1.0.69814";
const TEMPLATE_DIR = join(import.meta.dirname, "..", "templates");
const FIXTURE_DIR = join(import.meta.dirname, "fixtures");
const README = readFileSync(join(TEMPLATE_DIR, "README.md"), "utf8");

/** The specs M3-03 hand-authors. */
const HAND_AUTHORED = [63, 70, 72] as const;

/**
 * Each spec's interrupt, which must be excluded and never pressed. Ids are
 * checked against the fixture like every other id: Counterspell (63),
 * Rebuke (70), Pummel (72).
 */
const INTERRUPTS: Readonly<Record<number, number>> = { 63: 2139, 70: 96231, 72: 6552 };

/**
 * Priority-loop step counts per route, published in templates/README.md:
 * [cooldown setting off, cooldown setting on]. The on column appends every
 * `behindCooldownSetting` cooldowns line as a Priority child after the body.
 */
const PUBLISHED_STEPS: Readonly<
  Record<number, Readonly<Record<string, readonly [number, number]>>>
> = {
  63: { Default: [6, 6] },
  70: { Default: [28, 45], AoE: [28, 45] },
  72: { Default: [21, 45], AoE: [21, 45] },
};

/** GSE's citation for the pause-while-modifier click handling. */
const PAUSE_SOURCE = "Storage.lua@942d137#L2873-L2880";

interface IdLine {
  where: string;
  spellId: number;
  role?: string | undefined;
  unlock?: Unlock | undefined;
  note?: string | undefined;
  verify?: boolean | undefined;
  verifyReason?: string | undefined;
  provenance: string;
  source?: string | undefined;
  gate?: string | undefined;
  atCursor?: boolean | undefined;
}

function loadFixture(specId: number): SpellFixture {
  return SpellFixtureSchema.parse(
    JSON.parse(readFileSync(join(FIXTURE_DIR, `${specId}-${BUILD}.json`), "utf8")),
  );
}

/** The raw template, with the schema's array defaults filled so a scan never depends on it parsing. */
function loadRaw(specId: number): { text: string; json: unknown; template: RotationTemplate } {
  const text = readFileSync(join(TEMPLATE_DIR, `${specId}.json`), "utf8");
  const json: unknown = JSON.parse(text);
  const template = {
    everyClick: [],
    aoe: [],
    cooldowns: [],
    stub: [],
    excluded: [],
    opener: null,
    activationNotes: [],
    ...(json as object),
  } as unknown as RotationTemplate;
  return { text, json, template };
}

/** Every line that names a spell id as a field, with where it sits. */
function idLines(template: RotationTemplate): IdLine[] {
  return [
    ...template.priority.map((line, i) => ({ ...line, where: `priority[${i}]` })),
    ...template.aoe.map((line, i) => ({ ...line, where: `aoe[${i}]` })),
    ...template.cooldowns.map((line, i) => ({ ...line, where: `cooldowns[${i}]` })),
    ...template.stub.map((line, i) => ({ ...line, where: `stub[${i}]` })),
    ...template.excluded.map((line, i) => ({ ...line, where: `excluded[${i}]` })),
    ...(template.opener?.spells ?? []).map((line, i) => ({
      ...line,
      where: `opener.spells[${i}]`,
    })),
  ];
}

/** Lines the generator filters by level and presses, which each carry an unlock. */
function unlockedLines(template: RotationTemplate): IdLine[] {
  return idLines(template).filter((line) => !line.where.startsWith("excluded"));
}

/**
 * Every number an everyClick line presses through a cast or use command,
 * read with a plain regex so this does not lean on `src/macro.ts`.
 */
function rawPressedNumbers(line: string): number[] {
  const numbers: number[] = [];
  for (const commandLine of line.split(/\r\n|\r|\n|\u2028|\u2029|\u0085/)) {
    const match = /^\s*\/(cast|spell|castrandom|use|userandom)\b(.*)$/is.exec(commandLine);
    if (!match) continue;
    const args = (match[2] ?? "").replace(/\[[^\]]*\]/g, " ");
    for (const token of args.match(/!?\d+/g) ?? []) numbers.push(Number(token.replace(/^!/, "")));
  }
  return numbers;
}

/** Every spell id the template mentions anywhere. */
function allSpellIds(template: RotationTemplate): number[] {
  return [
    ...idLines(template).map((line) => line.spellId),
    ...template.aoe.flatMap((line) => (line.swapFor === undefined ? [] : [line.swapFor])),
    ...template.everyClick.flatMap((line) =>
      rawPressedNumbers(line.line).filter((n) => n !== 13 && n !== 14),
    ),
  ];
}

/** Every spell id a compiled sequence or its stub would press. */
function pressedIds(template: RotationTemplate): Set<number> {
  return new Set([
    ...template.priority.map((line) => line.spellId),
    ...template.aoe.map((line) => line.spellId),
    ...template.cooldowns.map((line) => line.spellId),
    ...template.stub.map((line) => line.spellId),
    ...template.everyClick.flatMap((line) => rawPressedNumbers(line.line)),
    ...(template.opener?.spells ?? []).map((line) => line.spellId),
  ]);
}

/** Every gate a template writes. */
function gates(template: RotationTemplate): string[] {
  return [
    ...template.cooldowns.flatMap((line) => (line.gate === undefined ? [] : [line.gate])),
    ...template.stub.map((line) => line.gate),
  ];
}

/** Every piece of prose a player or a model could read. */
function prose(template: RotationTemplate): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  const add = (where: string, text: string | undefined): void => {
    if (text !== undefined) out.push({ where, text });
  };
  add("notes", template.notes);
  const groups: [string, readonly Record<string, unknown>[]][] = [
    ["everyClick", template.everyClick],
    ["priority", template.priority],
    ["aoe", template.aoe],
    ["cooldowns", template.cooldowns],
    ["stub", template.stub],
    ["excluded", template.excluded],
    ["activationNotes", template.activationNotes],
    ["opener.spells", template.opener?.spells ?? []],
  ];
  for (const [group, lines] of groups) {
    lines.forEach((line, i) => {
      for (const key of ["note", "reason", "why", "verifyReason", "text"]) {
        const value = line[key];
        if (typeof value === "string") add(`${group}[${i}].${key}`, value);
      }
    });
  }
  return out;
}

/** Priority children per route: the body, and the AoE variant when the template has one. */
function routeChildren(template: RotationTemplate): Record<string, number> {
  const body = template.priority.map((line) => line.spellId);
  const routes: Record<string, number> = { Default: body.length };
  if (template.aoe.length > 0) {
    let aoe = [...body];
    for (const line of template.aoe) {
      const swapFor = line.swapFor;
      aoe =
        swapFor !== undefined
          ? aoe.map((spellId) => (spellId === swapFor ? line.spellId : spellId))
          : [line.spellId, ...aoe.filter((spellId) => spellId !== line.spellId)];
    }
    routes.AoE = aoe.length;
  }
  return routes;
}

const priorityLoopSteps = (children: number): number => (children * (children + 1)) / 2;

/**
 * A tripwire for phrasings that claim or imply a sequence reads combat state
 * (AGENTS.md, "No combat-state claims"). It is not the gate: human review
 * reads all template prose regardless.
 */
const COMBAT_STATE_CLAIMS: readonly RegExp[] = [
  /\b(?:comes?|came|is|are)\s+off\s+cooldown\b/i,
  /\b(?:use[sd]?|press(?:es|ed)?|casts?|fire[sd]?|spends?)\s+(?:it\s+|them\s+)?(?:on|off)\s+cooldown\b/i,
  /\bwhen(?:ever)?\s+(?:it|they|the\s+\w+|\w+)(?:'s|’s|\s+(?:is|are|comes?|becomes?))\s+(?:ready|available|up|off)\b/i,
  /\bwhen(?:ever)?\s+(?:ready|available)\b/i,
  /\bas soon as\b/i,
  /\b(?:at|with)\s+\d+\s+(?:holy power|rage|runic power|energy|mana|combo points?|stacks?|charges?|chi|soul shards?|insanity|maelstrom|astral power)\b/i,
  /\b(?:holy power|rage|runic power|energy|mana|combo points?|chi|soul shards?|insanity|maelstrom|astral power)\s+(?:is|are|reaches|hits|gets|goes)\b/i,
  /\b(?:when(?:ever)?|after|once)\b[^.;]{0,40}\bprocs?\b/i,
  /\b(?:while|when(?:ever)?|once|if|as long as)\b[^.;]{0,40}\b(?:is|are)\s+(?:active|up|present)\b/i,
  /\b(?:buff|debuff|proc|aura|enrage)s?\s+(?:drops?|falls?\s+off|expires?)\b/i,
  /\bkeeps?\b[^.;]{0,30}\b(?:buff|debuff|aura|enrage|dot)s?\b/i,
  /\bwhen\s+(?:the\s+)?(?:buff|debuff|proc|enrage)\b/i,
  /\b(?:below|under|above)\s+\d+\s?%/i,
  /\b(?:low|high|full)[- ](?:health|hp)\b/i,
  /\b(?:health|hp)\s+(?:is\s+)?(?:low|below|under|above)\b/i,
  /(?<!\b(?:never|not|cannot|can't|doesn't|won't)\s+)\breacts?\s+to\b/i,
  /(?<!\b(?:never|not|cannot|can't|doesn't|won't)\s+)\b(?:detects?|checks?|tracks?|senses?|knows?|sees?)\s+(?:if|whether|when)\b/i,
  /\bif\s+(?:the\s+)?(?:target|enemy|buff|debuff|cooldown|rage|holy power|resource)\b/i,
  /\b(?:when(?:ever)?|if|once|while)\b[^.;]{0,30}\b\d+\+?\s+(?:or more\s+)?(?:enemies|targets)\b/i,
  /\b(?:more than|at least)\s+\d+\s+(?:enemies|targets)\b/i,
];

const claims = (text: string): boolean => COMBAT_STATE_CLAIMS.some((pattern) => pattern.test(text));

describe("combat-state claim tripwire", () => {
  it("catches the phrasings review found missing", () => {
    for (const claim of [
      "Cast it when Art of War procs.",
      "as soon as Holy Power reaches 5",
      "Use it when it is ready.",
      "at 5 Holy Power",
      "whenever Hot Streak procs",
      "while Hot Streak is active",
      "with 5 Holy Power",
      "whenever it's available",
      "Keeps the Enrage buff up",
      "after a Hot Streak proc",
      "on low-health targets",
      "Pressed while Art of War is active.",
    ]) {
      expect(claims(claim), claim).toBe(true);
    }
  });

  it("passes honest sentences", () => {
    for (const text of [
      "A sequence cannot see whether a proc is active.",
      "GSE never reacts to procs",
      "when your character reaches 10 it applies",
      "for 3+ targets",
      "Plain /cast skips a spell that is on cooldown.",
      "Press it yourself when you choose to; the sequence cannot see procs.",
      "Held behind Alt so the cooldown is not wasted at the end of a pull.",
      "Off the global cooldown, so it is the first stub line.",
      "Conditions on rage, Enrage, procs, cooldown timers, enemy count and target health are dropped.",
    ]) {
      expect(claims(text), text).toBe(false);
    }
  });
});

describe.each(HAND_AUTHORED)("template %i", (specId) => {
  const fixture = loadFixture(specId);
  const rows = new Map<number, SpellRow>(fixture.spells.map((row) => [row.spellId, row]));
  const { text: rawText, json, template } = loadRaw(specId);

  it("is a 12.1.0 draft whose fixture names the build and the derivation command", () => {
    expect(template.gameVersion).toBe("12.1.0");
    expect(template.status).toBe("draft");
    expect(template.sources.some((source) => source.includes(BUILD))).toBe(true);
    expect(fixture.build).toBe(BUILD);
    expect(fixture.specId).toBe(specId);
    expect(fixture.gameVersion).toBe(template.gameVersion);
    expect(fixture.derivation.baselineAndSpec).toContain("derive_spec_spells.py");
    expect(fixture.derivation.baselineAndSpec).toContain(`--spec ${specId}`);
    expect(fixture.derivation.fixture).toContain("extract_spell_fixture.py");
    expect(fixture.derivation.fixture).toContain(`--spec ${specId}`);
  });

  it("parses against the shippable schema bound to its DB2 fixture", () => {
    const result = templateSchemaWithSpellData(fixture.spells).safeParse(json);
    expect(result.success, JSON.stringify(result.error?.issues, null, 2)).toBe(true);
  });

  it("uses only integer spell ids that exist in the DB2 fixture for this spec", () => {
    const ids = allSpellIds(template);
    expect(ids.length).toBeGreaterThan(0);
    for (const spellId of ids) {
      expect(Number.isInteger(spellId), `${spellId}`).toBe(true);
      expect(rows.has(spellId), `spell ${spellId} is not in the ${specId} fixture`).toBe(true);
    }
  });

  it("never picks an unnamed row or a class/spec title row", () => {
    const spec = getSpec(specId);
    const className = spec === undefined ? undefined : getClass(spec.classId)?.name;
    const titles = new Set([className, `${spec?.name ?? ""} ${className ?? ""}`]);
    for (const spellId of allSpellIds(template)) {
      const name = rows.get(spellId)?.name;
      expect(name, `spell ${spellId}`).toBeTruthy();
      expect(titles.has(name ?? undefined), `spell ${spellId} is a title row (${name})`).toBe(
        false,
      );
    }
  });

  it("presses no passive spell", () => {
    for (const spellId of pressedIds(template)) {
      if (spellId === 13 || spellId === 14) continue;
      expect(rows.get(spellId)?.passive, `spell ${spellId} passive`).toBe(false);
    }
  });

  it("takes every unlock from the DB2 evidence, with each point count's currency", () => {
    for (const line of unlockedLines(template)) {
      const row = rows.get(line.spellId);
      const unlock = line.unlock;
      expect(unlock, `${line.where} (${line.spellId}) has no unlock`).toBeDefined();
      if (row === undefined || unlock === undefined) continue;
      if (unlock.kind === "level") {
        expect(row.level, `${line.where} (${line.spellId}) level`).toBe(unlock.level);
        continue;
      }
      const nodeRow = nodeRowFor(unlock, row, rows);
      const node = nodeRow?.traitNodes.find(
        (candidate) => candidate.traitNodeId === unlock.traitNodeId,
      );
      expect(node, `${line.where} (${line.spellId}) node ${unlock.traitNodeId}`).toBeDefined();
      if (node === undefined) continue;
      expect(unlock.spentRequired, `${line.where} spentRequired`).toBe(requiredSpent(node));
      if (unlock.spentRequired === undefined) {
        expect(unlock.traitCurrencyId, `${line.where} traitCurrencyId`).toBeUndefined();
      } else {
        expect(requiredCurrencies(node), `${line.where} traitCurrencyId`).toContain(
          unlock.traitCurrencyId,
        );
      }
      expect(unlock.granted === true, `${line.where} granted`).toBe(node.granted.length > 0);
      if (unlock.grantedVia !== undefined) {
        expect(nodeRow?.name, `${line.where} grantedVia name`).toBe(row.name);
        expect(nodeRow?.iconFileDataId, `${line.where} grantedVia icon`).toBe(row.iconFileDataId);
      }
    }
  });

  it("labels granted nodes 'granted by the spec' and every other talent line as skipped until learned", () => {
    for (const line of unlockedLines(template)) {
      const unlock = line.unlock;
      if (unlock?.kind !== "talent") continue;
      const row = rows.get(line.spellId);
      const node =
        row === undefined
          ? undefined
          : nodeRowFor(unlock, row, rows)?.traitNodes.find(
              (candidate) => candidate.traitNodeId === unlock.traitNodeId,
            );
      const granted = (node?.granted.length ?? 0) > 0;
      expect(unlockLabel(unlock), line.where).toBe(granted ? LABEL_GRANTED : LABEL_TALENT);
    }
  });

  it("flags every duplicate-name pick with verify and a reason", () => {
    for (const line of idLines(template)) {
      const name = rows.get(line.spellId)?.name;
      const siblings = fixture.spells.filter(
        (row) => row.name === name && row.spellId !== line.spellId,
      );
      if (siblings.length === 0) continue;
      expect(line.verify, `${line.where} (${line.spellId} ${name}) shares its name`).toBe(true);
      expect(line.verifyReason, `${line.where}`).toBeTruthy();
    }
  });

  it("flags every choice-node pick with verify and a reason naming the node", () => {
    for (const line of unlockedLines(template)) {
      const unlock = line.unlock;
      if (unlock?.kind !== "talent") continue;
      const node = rows
        .get(line.spellId)
        ?.traitNodes.find((candidate) => candidate.traitNodeId === unlock.traitNodeId);
      if (node === undefined || !isChoiceNode(node)) continue;
      expect(line.verify, `${line.where} is on choice node ${node.traitNodeId}`).toBe(true);
      expect(line.verifyReason ?? "", line.where).toContain(String(node.traitNodeId));
    }
  });

  it("gives every line a provenance, and cites path@sha from sources on sourced lines", () => {
    const lines: { where: string; provenance: string; source?: string | undefined }[] = [
      ...template.everyClick.map((line, i) => ({ ...line, where: `everyClick[${i}]` })),
      ...template.activationNotes.map((line, i) => ({ ...line, where: `activationNotes[${i}]` })),
      ...idLines(template),
    ];
    for (const line of lines) {
      expect(PROVENANCE, line.where).toContain(line.provenance);
      expect(line.provenance, `${line.where}: a hand-authored line is sourced`).not.toBe("verify");
      if (line.provenance === "simc-apl" || line.provenance === "gse-sample") {
        const ref = parseSourceRef(line.source ?? "");
        expect(ref, `${line.where} source`).toBeDefined();
        expect(
          template.sources.some((source) =>
            source.startsWith(`${line.provenance}: ${ref?.pathAtSha ?? ""}`),
          ),
          `${line.where}`,
        ).toBe(true);
      }
    }
  });

  it("has no /castsequence outside an opener, and no talent conditional with any prefix", () => {
    if (template.opener === null) expect(rawText).not.toMatch(/\/castsequence\b/i);
    for (const line of template.everyClick) {
      expect(line.line).not.toMatch(/\/castsequence\b/i);
    }
    expect(rawText).not.toMatch(/\[[^\]]*talent\s*:/i);
    for (const gate of gates(template)) {
      expect(gate).not.toMatch(/talent\s*:/i);
    }
  });

  it("writes macro text on \\n-separated lines with ids only, and /use only for trinket slots", () => {
    const names = fixture.spells
      .map((row) => row.name)
      .filter((name): name is string => name !== null && name.length >= 4);
    for (const { line } of template.everyClick) {
      expect(line, "Unicode format character").not.toMatch(/\p{Cf}/u);
      for (const text of line.split("\n")) {
        if (/^[ \t]*$/.test(text)) continue;
        expect(text, "a macro line is a command, directive, comment or variable call").toMatch(
          /^[ \t]*(?:\/|#show(?:tooltip)?(?![A-Za-z])|--|=)/,
        );
      }
      expect(line, "hidden line break").not.toMatch(/[\r\v\f\u0085\u2028\u2029]/);
      for (const { command, argument } of macroArguments(line)) {
        expect(argument, line).toMatch(ID_ARGUMENT);
        const slot = argument.replace(/^!/, "");
        if (command.startsWith("use")) expect(["13", "14"], line).toContain(slot);
        else expect(["13", "14"], line).not.toContain(slot);
      }
      for (const name of names) {
        expect(line.toLowerCase(), `"${line}" names ${name}`).not.toContain(name.toLowerCase());
      }
      expect(line).not.toMatch(/@\s*cursor|target\s*=\s*cursor/i);
    }
    for (const gate of gates(template)) {
      expect(gate).not.toMatch(/[;\n\r\v\f\u0085\u2028\u2029]/);
      expect(gate).not.toMatch(/known\s*:\s*[^\d]/i);
    }
  });

  it("excludes the spec's interrupt, and presses nothing it excludes", () => {
    const interrupt = INTERRUPTS[specId];
    expect(interrupt).toBeDefined();
    const excluded = new Set(template.excluded.map((line) => line.spellId));
    expect(excluded.has(interrupt ?? -1), `interrupt ${interrupt} is not excluded`).toBe(true);
    const pressed = pressedIds(template);
    for (const spellId of excluded) {
      expect(pressed.has(spellId), `excluded ${spellId} is pressed`).toBe(false);
    }
    for (const line of template.excluded) {
      expect(line.why.trim().length, `excluded ${line.spellId}`).toBeGreaterThan(0);
    }
  });

  it("orders levelling lines by unlock level, naming exactly the lower-unlock lines each outranks", () => {
    const levelled = template.priority.flatMap((line, index) =>
      line.unlock?.kind === "level" ? [{ line, index, level: line.unlock.level }] : [],
    );
    for (const [position, earlier] of levelled.entries()) {
      const outranked = new Set(
        levelled.slice(position + 1).filter((later) => later.level < earlier.level),
      );
      const note = earlier.line.note ?? "";
      for (const other of levelled) {
        if (other === earlier) continue;
        const mention = `${rows.get(other.line.spellId)?.name ?? "?"} (level ${other.level})`;
        const above = outranked.has(other);
        expect(
          note.includes(mention),
          `priority[${earlier.index}] (level ${earlier.level}) ${above ? "sits above" : "does not sit above"} ${mention}; its note must ${above ? "" : "not "}say so`,
        ).toBe(above);
      }
    }
  });

  it("publishes Priority step counts per route that n(n+1)/2 reproduces, cooldown setting off and on", () => {
    const published = PUBLISHED_STEPS[specId] ?? {};
    const always = template.cooldowns.filter((line) => !line.behindCooldownSetting).length;
    const setting = template.cooldowns.filter((line) => line.behindCooldownSetting).length;
    const routes = routeChildren(template);
    expect(Object.keys(routes).sort()).toEqual(Object.keys(published).sort());
    for (const [route, children] of Object.entries(routes)) {
      const off = priorityLoopSteps(children + always);
      const on = priorityLoopSteps(children + always + setting);
      expect([off, on], `${specId} ${route}`).toEqual(published[route]);
      const row = new RegExp(
        `\\|\\s*${specId}\\s*\\|\\s*${route}\\s*\\|\\s*${off}\\s*\\|\\s*${on}\\s*\\|`,
      );
      expect(README, `README step-count row for ${specId} ${route}`).toMatch(row);
    }
    if (template.everyClick.length > 0) expect(README).toMatch(/Repeat[^\n]*Interval 2/);
  });

  it("says in the note why W_COOLDOWN_NO_COMBAT does not apply to each burst body line", () => {
    for (const line of [...template.priority, ...template.aoe]) {
      if (line.role !== "burst") continue;
      expect(line.note ?? "", `burst ${line.spellId}`).toContain("W_COOLDOWN_NO_COMBAT");
    }
  });

  it("puts ground-targeted spells only on stub lines, behind a modifier, within 255 characters", () => {
    for (const line of [...template.aoe, ...template.cooldowns]) {
      expect(line.atCursor, `${line.spellId} is ground-targeted outside the stub`).not.toBe(true);
    }
    for (const line of template.stub) {
      expect(line.gate, `stub ${line.spellId}`).toMatch(/\bmod:(shift|ctrl|alt)\b/);
      expect(line.gate, `stub ${line.spellId}`).toMatch(/\bnochanneling\b/);
    }
    if (template.stub.length > 0) {
      expect(template.everyClick).toEqual([]);
      expect(template.cooldowns).toEqual([]);
      expect(stubMacroLength(template.stub)).toBeLessThanOrEqual(MACRO_TEXT_LIMIT);
    }
  });

  it("cites GSE's pause-while-Alt handling when any line is gated on Alt", () => {
    if (!gates(template).some((gate) => /\bmod:alt\b/.test(gate))) return;
    const note = template.activationNotes.find((entry) => entry.source === PAUSE_SOURCE);
    expect(note, `no activation note citing ${PAUSE_SOURCE}`).toBeDefined();
    expect(note?.verify).not.toBe(true);
    if (template.stub.length > 0) {
      expect(note?.text).toBe(
        "The pause options do not affect stub lines; with Alt pause on, the sequence itself skips that press.",
      );
    } else {
      expect(note?.text).toMatch(/\bAlt\b/);
      expect(note?.text).toMatch(/reload/);
      expect(note?.note).toContain("L2756-L2763");
    }
  });

  it("tells the player how many clicks Alt may be held before a gated cooldown fires (M3-03F item 1)", () => {
    const altCooldowns = template.cooldowns.filter((line) => /\bmod:alt\b/.test(line.gate ?? ""));
    // A latency note names a click count: a digit immediately before "clicks".
    const latencyNote = (entry: { text: string }): boolean =>
      /\bAlt\b/.test(entry.text) && /\b\d+\s+clicks?\b/.test(entry.text);
    // Fire's Alt lines are stub lines, pressed by the modifier directly, so
    // there is no loop latency and no such note is required.
    if (altCooldowns.length === 0) {
      expect(
        template.activationNotes.find(latencyNote),
        "a stub-only template needs no Alt-hold latency note",
      ).toBeUndefined();
      return;
    }
    // A behindCooldownSetting cooldown at the lowest priority appears only in
    // the loop's final Priority step, so its worst-case latency is the route's
    // Priority-loop step count with the cooldown setting on (the max over
    // routes). Computed here independently of PUBLISHED_STEPS.
    const always = template.cooldowns.filter((line) => !line.behindCooldownSetting).length;
    const setting = template.cooldowns.filter((line) => line.behindCooldownSetting).length;
    const worstClicks = Math.max(
      ...Object.values(routeChildren(template)).map((children) =>
        priorityLoopSteps(children + always + setting),
      ),
    );
    const seconds = Math.round((worstClicks * template.clickRate) / 1000);
    const note = template.activationNotes.find(latencyNote);
    expect(note, "an activation note states the Alt-hold latency in clicks").toBeDefined();
    expect(note?.text, "the note names the worst-case click count").toContain(
      `${worstClicks} clicks`,
    );
    expect(note?.text, "the note gives the latency in seconds").toMatch(
      new RegExp(`about ${seconds} second`),
    );
    expect(note?.verify, "the latency note is not itself unverified").not.toBe(true);
  });

  it("keeps the floor at 10 with a body line a character can press within 10 levels", () => {
    expect(template.minTemplateLevel).toBe(MIN_TEMPLATE_LEVEL);
    const floor = template.minTemplateLevel ?? MIN_TEMPLATE_LEVEL;
    expect(
      template.priority.some(
        (line) => line.unlock?.kind === "level" && line.unlock.level <= floor + FLOOR_REACH,
      ),
    ).toBe(true);
  });

  it("keeps any opener max-level only", () => {
    if (template.opener === null) return;
    const cap = LEVEL_CAP[template.gameVersion];
    expect(cap).toBeDefined();
    expect(template.opener.minLevel).toBe(cap);
  });

  it("trips no combat-state claim pattern in any note, reason, why, verifyReason or activation note", () => {
    const texts = prose(template);
    expect(texts.length).toBeGreaterThan(0);
    for (const { where, text } of texts) {
      for (const claim of COMBAT_STATE_CLAIMS) {
        expect(text, `${where} matches ${claim}`).not.toMatch(claim);
      }
    }
  });
});

describe("spec-specific review rulings", () => {
  it("Fire: Pyroblast is a Shift stub line, Fire Blast is the base id, Combustion precedes Meteor", () => {
    const { template } = loadRaw(63);
    const fixture = loadFixture(63);
    expect(template.priority.map((line) => line.spellId)).toEqual([133, 319836, 2948]);
    const stubIds = template.stub.map((line) => line.spellId);
    expect(stubIds.indexOf(190319)).toBeGreaterThanOrEqual(0);
    expect(stubIds.indexOf(190319)).toBeLessThan(stubIds.indexOf(153561));
    const pyroblast = template.stub.find((line) => line.spellId === 11366);
    expect(pyroblast?.gate).toMatch(/\bmod:shift\b/);
    expect(pyroblast?.reason).toMatch(/cannot see procs/);
    const flamestrike = template.stub.find((line) => line.spellId === 2120);
    expect(flamestrike?.atCursor).toBe(true);
    expect(template.aoe).toEqual([]);
    expect(template.notes).toContain("casts no AoE unless the modifier is held");
    const fireBlast = fixture.spells.find((row) => row.spellId === 108853);
    expect(fireBlast?.traitNodes.some((node) => node.overridesSpellId === 319836)).toBe(true);
    expect(fixture.spells.find((row) => row.spellId === 319836)?.level).toBe(2);
  });

  it("Fury: Avatar and Bladestorm share choice node 90415 and are both verify", () => {
    const { template } = loadRaw(72);
    for (const spellId of [107574, 227847]) {
      const line = template.cooldowns.find((candidate) => candidate.spellId === spellId);
      expect(line?.unlock).toMatchObject({ kind: "talent", traitNodeId: 90415 });
      expect(line?.verify).toBe(true);
      expect(line?.verifyReason).toContain("90415");
    }
    const row = loadFixture(72).spells.find((candidate) => candidate.spellId === 107574);
    expect(row?.traitNodes.find((node) => node.traitNodeId === 90415)?.entrySpellIds).toEqual([
      107574, 227847,
    ]);
  });

  it("Retribution: Templar's Verdict names its Final Verdict override, which the fixture shows", () => {
    const { template } = loadRaw(70);
    const verdict = template.priority.find((line) => line.spellId === 85256);
    expect(verdict?.note).toContain("Final Verdict (383328)");
    const finalVerdict = loadFixture(70).spells.find((row) => row.spellId === 383328);
    expect(finalVerdict?.traitNodes.some((node) => node.overridesSpellId === 85256)).toBe(true);
  });

  it("Retribution: Hammer of Wrath presses active 24275, granted via passive 1241288 on node 81510", () => {
    const { template } = loadRaw(70);
    const fixture = loadFixture(70);
    const line = template.priority.find((candidate) => candidate.spellId === 24275);
    expect(line?.unlock).toEqual({
      kind: "talent",
      traitNodeId: 81510,
      granted: true,
      grantedVia: 1241288,
    });
    expect(line?.verify).toBe(true);
    expect(line?.verifyReason).toContain("inferred from name and icon, not from a DB2 link");
    expect(template.priority.some((candidate) => candidate.spellId === 1241288)).toBe(false);
    const active = fixture.spells.find((row) => row.spellId === 24275);
    const passive = fixture.spells.find((row) => row.spellId === 1241288);
    expect(active?.passive).toBe(false);
    expect(passive?.passive).toBe(true);
    expect(active?.iconFileDataId).toBe(passive?.iconFileDataId);
    expect(passive?.traitNodes.find((node) => node.traitNodeId === 81510)?.granted).not.toEqual([]);
    expect(line?.unlock === undefined ? undefined : unlockLabel(line.unlock)).toBe(LABEL_GRANTED);
  });
});
