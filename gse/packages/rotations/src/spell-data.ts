/**
 * Checking a template against DB2 spell evidence: the per-spec fixture
 * `scripts/extract_spell_fixture.py` writes (`tests/fixtures/<specId>-<build>.json`),
 * and, from M3-01, the same rows from `@gse/wow-data`.
 *
 * `templateSchemaWithSpellData(spells)` is `ShippableTemplateSchema` plus:
 *
 * - every spell id the template names exists in the data;
 * - no pressed line (priority, aoe, cooldowns, stub, opener, everyClick) names
 *   a passive spell (SpellMisc `Attributes_0 & 0x40`), which presses nothing;
 * - a level unlock equals the row's learn level, and a row without one cannot
 *   take a level unlock;
 * - a talent unlock names a node the spell sits on (or, with `grantedVia`, a
 *   node the named same-name, same-icon spell sits on), with `spentRequired`
 *   and `traitCurrencyId` equal to the node's largest point gate and its
 *   currency, and `granted` true exactly when the node is granted to the spec;
 * - a line whose node is a choice (more than one spell on it) is marked
 *   `verify: true`, because a player has only one of them.
 */
import { z } from "zod";

import { macroPressedIds } from "./macro";
import { type RotationTemplate, ShippableTemplateSchema, type Unlock } from "./schema";

const IntSchema = z.number().int();

export const SpentGateSchema = z.strictObject({
  traitCondId: IntSchema.positive(),
  traitCurrencyId: IntSchema.nonnegative(),
  spentAmountRequired: IntSchema.positive(),
});

export const GrantSchema = z.strictObject({
  traitCondId: IntSchema.positive(),
  grantedRanks: IntSchema.nonnegative(),
});

/** One talent-tree node a spell sits on, as DB2 evidence. */
export const TraitNodeEvidenceSchema = z.strictObject({
  traitNodeId: IntSchema.positive(),
  traitTreeId: IntSchema.positive(),
  /** Raw `TraitNode.Type`. */
  nodeType: IntSchema.nonnegative(),
  /** Non-zero on a hero-talent node. */
  traitSubTreeId: IntSchema.nonnegative(),
  /** Every spell on the node's entries; more than one means the player picks one. */
  entrySpellIds: z.array(IntSchema.positive()).min(1),
  /** Raw `TraitDefinition.OverridesSpellID` for this spell's entry, 0 when none. */
  overridesSpellId: IntSchema.nonnegative(),
  spentGates: z.array(SpentGateSchema),
  granted: z.array(GrantSchema),
});

export const SpellLevelsEvidenceSchema = z.strictObject({
  baseLevel: IntSchema.nonnegative(),
  spellLevel: IntSchema.nonnegative(),
  maxLevel: IntSchema.nonnegative(),
});

export const SpellRowSchema = z.strictObject({
  spellId: IntSchema.positive(),
  name: z.string().nullable(),
  /** The learn level from the class-baseline/spec join; null for every other row. */
  level: IntSchema.min(1).nullable(),
  source: z.enum(["class-baseline", "spec", "talent", "hero-talent"]),
  /** SpellMisc `Attributes_0 & 0x40` on the DifficultyID 0 row; null when there is no such row. */
  passive: z.boolean().nullable(),
  /** SpellMisc `SpellIconFileDataID` on the DifficultyID 0 row; null when there is no such row. */
  iconFileDataId: IntSchema.nonnegative().nullable(),
  spellLevels: z.array(SpellLevelsEvidenceSchema),
  traitNodes: z.array(TraitNodeEvidenceSchema),
});

export const SpellFixtureSchema = z.strictObject({
  build: z.string().min(1),
  gameVersion: z.string().min(1),
  specId: IntSchema.positive(),
  source: z.string().min(1),
  derivation: z.strictObject({ baselineAndSpec: z.string().min(1), fixture: z.string().min(1) }),
  notes: z.string().min(1),
  classId: IntSchema.positive(),
  classSkillLine: IntSchema.positive(),
  traitTrees: z.array(IntSchema.positive()),
  spells: z.array(SpellRowSchema),
});

export type SpellRow = z.infer<typeof SpellRowSchema>;
export type TraitNodeEvidence = z.infer<typeof TraitNodeEvidenceSchema>;
export type SpellFixture = z.infer<typeof SpellFixtureSchema>;

/** The largest point gate on a node, or `undefined` when it has none. */
export function requiredSpent(node: TraitNodeEvidence): number | undefined {
  if (node.spentGates.length === 0) return undefined;
  return Math.max(...node.spentGates.map((gate) => gate.spentAmountRequired));
}

/** The currencies of the node's largest point gate, ascending; empty when it has none. */
export function requiredCurrencies(node: TraitNodeEvidence): number[] {
  const spent = requiredSpent(node);
  if (spent === undefined) return [];
  return [
    ...new Set(
      node.spentGates
        .filter((gate) => gate.spentAmountRequired === spent)
        .map((gate) => gate.traitCurrencyId),
    ),
  ].sort((a, b) => a - b);
}

/** Whether a talent unlock's node is a choice between several spells. */
export function isChoiceNode(node: TraitNodeEvidence): boolean {
  return node.entrySpellIds.length > 1;
}

/** The label the generator shows for a granted node. */
export const LABEL_GRANTED = "granted by the spec";
/** The label the generator shows for any other talent line. */
export const LABEL_TALENT = "talent: skipped until you learn it";

/**
 * The label the generator (M4-02) shows for a line's unlock: the level, or
 * "granted by the spec" for a granted node, or "talent: skipped until you
 * learn it" for every other talent line (point-gated, choice or plain).
 */
export function unlockLabel(unlock: Unlock): string {
  if (unlock.kind === "level") return `unlocks at level ${unlock.level}`;
  return unlock.granted === true ? LABEL_GRANTED : LABEL_TALENT;
}

/** The row whose nodes a talent unlock is checked against: the spell itself, or its `grantedVia`. */
export function nodeRowFor(
  unlock: Unlock,
  row: SpellRow,
  rows: ReadonlyMap<number, SpellRow>,
): SpellRow | undefined {
  if (unlock.kind !== "talent" || unlock.grantedVia === undefined) return row;
  return rows.get(unlock.grantedVia);
}

/** Why an unlock does not match a spell's evidence, or `undefined` when it does. */
export function unlockMismatch(
  unlock: Unlock,
  row: SpellRow,
  rows: ReadonlyMap<number, SpellRow> = new Map([[row.spellId, row]]),
): string | undefined {
  if (unlock.kind === "level") {
    if (row.level === null) {
      const nodes = row.traitNodes.map((node) => node.traitNodeId);
      return nodes.length > 0
        ? `spell ${row.spellId} has no DB2 learn level; it is a talent on node ${nodes.join(" or ")}`
        : `spell ${row.spellId} has no DB2 learn level and no talent node`;
    }
    if (unlock.level !== row.level) {
      return `spell ${row.spellId} is learned at level ${row.level} in DB2, not ${unlock.level}`;
    }
    return undefined;
  }
  const nodeRow = nodeRowFor(unlock, row, rows);
  if (unlock.grantedVia !== undefined) {
    if (unlock.grantedVia === row.spellId) {
      return `grantedVia names spell ${row.spellId} itself; drop it`;
    }
    if (nodeRow === undefined) {
      return `grantedVia ${unlock.grantedVia} is not in the spell data for this spec`;
    }
    if (
      nodeRow.name !== row.name ||
      nodeRow.iconFileDataId === null ||
      nodeRow.iconFileDataId !== row.iconFileDataId
    ) {
      return `grantedVia ${nodeRow.spellId} does not share the name and icon of spell ${row.spellId}, so the grant cannot be inferred`;
    }
  }
  if (nodeRow === undefined) return `spell ${row.spellId} has no node row`;
  const node = nodeRow.traitNodes.find((candidate) => candidate.traitNodeId === unlock.traitNodeId);
  if (node === undefined) {
    const nodes = nodeRow.traitNodes.map((candidate) => candidate.traitNodeId);
    return `trait node ${unlock.traitNodeId} is not a node of spell ${nodeRow.spellId} in the spell data (${nodes.length > 0 ? `nodes: ${nodes.join(", ")}` : "it has none"})`;
  }
  const spent = requiredSpent(node);
  if (unlock.spentRequired !== spent) {
    return spent === undefined
      ? `trait node ${node.traitNodeId} has no point gate; drop spentRequired`
      : `trait node ${node.traitNodeId} is gated at ${spent} points spent; spentRequired must be ${spent}`;
  }
  const currencies = requiredCurrencies(node);
  if (spent !== undefined && !currencies.includes(unlock.traitCurrencyId ?? -1)) {
    return `trait node ${node.traitNodeId} is gated at ${spent} points of currency ${currencies.join(" or ")}; traitCurrencyId must be ${currencies.join(" or ")}`;
  }
  const granted = node.granted.length > 0;
  if ((unlock.granted === true) !== granted) {
    return granted
      ? `trait node ${node.traitNodeId} is granted to the spec; set granted: true`
      : `trait node ${node.traitNodeId} is not granted to the spec; drop granted`;
  }
  return undefined;
}

type Path = (string | number)[];

interface UnlockedLine {
  spellId: number;
  unlock?: Unlock | undefined;
  verify?: boolean | undefined;
}

/** Every mismatch between a template and the spell data for its spec. */
export function spellDataIssues(
  template: RotationTemplate,
  spells: readonly SpellRow[],
): { path: Path; message: string }[] {
  const rows = new Map(spells.map((row) => [row.spellId, row]));
  const issues: { path: Path; message: string }[] = [];
  const known = (spellId: number, path: Path): SpellRow | undefined => {
    const row = rows.get(spellId);
    if (row === undefined) {
      issues.push({ path, message: `spell ${spellId} is not in the spell data for this spec` });
    }
    return row;
  };
  const notPassive = (row: SpellRow, path: Path): void => {
    if (row.passive === true) {
      issues.push({
        path,
        message: `spell ${row.spellId} is passive in DB2 (SpellMisc Attributes_0 & 0x40); a pressed line would press nothing`,
      });
    }
  };

  const unlocked: [UnlockedLine, Path][] = [
    ...template.priority.map((line, i): [UnlockedLine, Path] => [line, ["priority", i]]),
    ...template.aoe.map((line, i): [UnlockedLine, Path] => [line, ["aoe", i]]),
    ...template.cooldowns.map((line, i): [UnlockedLine, Path] => [line, ["cooldowns", i]]),
    ...template.stub.map((line, i): [UnlockedLine, Path] => [line, ["stub", i]]),
    ...(template.opener?.spells ?? []).map((line, i): [UnlockedLine, Path] => [
      line,
      ["opener", "spells", i],
    ]),
  ];
  for (const [line, path] of unlocked) {
    const row = known(line.spellId, [...path, "spellId"]);
    if (row === undefined) continue;
    notPassive(row, [...path, "spellId"]);
    if (line.unlock === undefined) continue;
    const mismatch = unlockMismatch(line.unlock, row, rows);
    if (mismatch !== undefined) {
      issues.push({ path: [...path, "unlock"], message: mismatch });
      continue;
    }
    if (line.unlock.kind === "talent" && line.verify !== true) {
      const traitNodeId = line.unlock.traitNodeId;
      const node = nodeRowFor(line.unlock, row, rows)?.traitNodes.find(
        (candidate) => candidate.traitNodeId === traitNodeId,
      );
      if (node !== undefined && isChoiceNode(node)) {
        issues.push({
          path: [...path, "verify"],
          message: `trait node ${node.traitNodeId} is a choice (${node.entrySpellIds.join(", ")}); a player has one of them, so the line is verify: true`,
        });
      }
      if (line.unlock.grantedVia !== undefined) {
        issues.push({
          path: [...path, "verify"],
          message: `a grantedVia link is inferred from name and icon, not a DB2 link, so the line is verify: true`,
        });
      }
    }
  }
  template.aoe.forEach((line, i) => {
    if (line.swapFor !== undefined) known(line.swapFor, ["aoe", i, "swapFor"]);
  });
  template.excluded.forEach((line, i) => known(line.spellId, ["excluded", i, "spellId"]));
  template.everyClick.forEach((line, i) => {
    for (const spellId of macroPressedIds(line.line)) {
      if (spellId === 13 || spellId === 14) continue;
      const row = known(spellId, ["everyClick", i, "line"]);
      if (row !== undefined) notPassive(row, ["everyClick", i, "line"]);
    }
  });
  return issues;
}

/** `ShippableTemplateSchema` bound to one spec's spell data. */
export function templateSchemaWithSpellData(spells: readonly SpellRow[]) {
  return ShippableTemplateSchema.superRefine((template, ctx) => {
    for (const { path, message } of spellDataIssues(template, spells)) {
      ctx.addIssue({ code: "custom", path, message });
    }
  });
}
