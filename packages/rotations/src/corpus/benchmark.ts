/**
 * A structural benchmark: measure a real corpus sequence the same way we
 * measure the wizard's output, and report the deltas. STRUCTURAL ONLY — block
 * usage, command mix, gating conditionals, spell-reference style, compiled
 * step count and block lengths. Nothing here computes, ranks or claims DPS,
 * throughput, or any in-combat behaviour: GSE cannot read combat state, and
 * neither a corpus macro nor a generated one reacts to it (AGENTS.md). A
 * `/run` line or an aura-reading Lua blob is counted as a structural fact —
 * "the author embedded combat-state-reading Lua" — never as evidence that the
 * rotation adapts.
 */
import {
  compileVersion,
  type GseBlock,
  isKnownBlockType,
  type LoopBlock,
  type Sequence,
  type StepFunction,
  type Version,
} from "@gse/core";

/** Every macro string anywhere in a block tree, in order. */
function macroLines(blocks: readonly GseBlock[] | undefined): string[] {
  const out: string[] = [];
  const visit = (block: GseBlock): void => {
    const macro = (block as { macro?: unknown }).macro;
    if (typeof macro === "string") out.push(macro);
    const macrotext = (block as { macrotext?: unknown }).macrotext;
    if (typeof macrotext === "string") out.push(macrotext);
    if (block.Type === "Loop") {
      for (const [key, value] of Object.entries(block)) {
        if (/^\d+$/.test(key)) visit(value as GseBlock);
      }
    }
    if (block.Type === "If") {
      const ifBlock = block as { 1?: GseBlock[]; 2?: GseBlock[] };
      for (const child of ifBlock[1] ?? []) visit(child);
      for (const child of ifBlock[2] ?? []) visit(child);
    }
  };
  for (const block of blocks ?? []) visit(block);
  return out;
}

/** The `spell` ids referenced by structured `spell`-type blocks (our generator's style). */
function spellBlockIds(blocks: readonly GseBlock[] | undefined): number[] {
  const out: number[] = [];
  const visit = (block: GseBlock): void => {
    if (block.Type === "Action") {
      const spell = (block as { spell?: unknown }).spell;
      if (typeof spell === "number") out.push(spell);
    }
    if (block.Type === "Loop") {
      for (const [key, value] of Object.entries(block)) {
        if (/^\d+$/.test(key)) visit(value as GseBlock);
      }
    }
  };
  for (const block of blocks ?? []) visit(block);
  return out;
}

/** The integer-keyed children of a Loop block, in order. */
function loopChildren(loop: LoopBlock): GseBlock[] {
  return Object.entries(loop)
    .filter(([key]) => /^\d+$/.test(key))
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([, value]) => value as GseBlock);
}

/** The name pattern in `/cast [conds] <ref>` — a trailing bare spell name (not an id). */
const CAST_TRAILING = /\/cast(?:sequence)?\s+(?:\[[^\]]*\]\s*)*(.+)$/i;

/** Count occurrences of a global regex without capturing. */
function count(text: string, re: RegExp): number {
  return (text.match(re) ?? []).length;
}

export interface VersionMetrics {
  key: string;
  /** `compileVersion` compiled step total (the number GSE runs against 255). */
  stepCount: number;
  /** The longest compiled block, in characters (against the 255 limit). */
  longestBlockChars: number;
  /** The StepFunction of the body Loop, if the version wraps its body in one. */
  bodyStepFunction?: StepFunction;
  /** Integer-keyed children of the body Loop (the priority/sequence lines). */
  bodyBlockCount: number;
  /** Action/other blocks before the body Loop (PreMacro-style). */
  preBlockCount: number;
  /** Action/other blocks after the body Loop (PostMacro-style). */
  postBlockCount: number;
  /** Inert `KeyPress` lines carried on the version. */
  keyPressLines: number;
  /** Inert `KeyRelease` lines carried on the version. */
  keyReleaseLines: number;
}

export interface SequenceMetrics {
  name: string;
  specId: number | undefined;
  versionCount: number;
  versions: VersionMetrics[];
  /** Max compiled step count across versions, and whether it breaks 255. */
  maxStepCount: number;
  overStepLimit: boolean;
  /** Max compiled block length across versions, and whether it breaks 255. */
  maxBlockChars: number;
  overBlockLimit: boolean;
  /** Macro command mix across the whole model. */
  commands: {
    cast: number;
    castsequence: number;
    use: number;
    run: number;
    targeting: number;
    startattack: number;
  };
  /** Gating conditional usage. `talent` should be 0 — `[talent:x/y]` was removed in 10.0. */
  conditionals: {
    known: number;
    mod: number;
    nochanneling: number;
    talent: number;
    cursor: number;
  };
  /** Spell-reference style: structured `spell`-id blocks vs bare names in `/cast` text. */
  spellRefs: { structuredIdBlocks: number; nameInCastText: number };
  /**
   * Structural markers of embedded combat-state-reading Lua. Counted, never
   * interpreted as adaptivity: GSE compiles the priority out of combat.
   */
  combatStateLua: { runLines: number; auraOrResourceProbes: number };
}

/** Whether a block is a Loop that carries a StepFunction (our body-loop shape). */
function asBodyLoop(block: GseBlock | undefined): LoopBlock | undefined {
  return block !== undefined && block.Type === "Loop" ? (block as LoopBlock) : undefined;
}

function versionMetrics(key: string, version: Version): VersionMetrics {
  const compiled = compileVersion(version, { versionKey: Number(key) });
  const longestBlockChars = Object.values(compiled.blockLengths).reduce(
    (max, len) => Math.max(max, len),
    0,
  );

  const actions = version.Actions ?? [];
  const loopIndex = actions.findIndex((b) => asBodyLoop(b) !== undefined);
  const bodyLoop = loopIndex >= 0 ? asBodyLoop(actions[loopIndex]) : undefined;

  const keyPress = Array.isArray(version.KeyPress) ? version.KeyPress.length : 0;
  const keyRelease = Array.isArray(version.KeyRelease) ? version.KeyRelease.length : 0;

  return {
    key,
    stepCount: compiled.stepCount,
    longestBlockChars,
    ...(bodyLoop?.StepFunction !== undefined ? { bodyStepFunction: bodyLoop.StepFunction } : {}),
    bodyBlockCount: bodyLoop ? loopChildren(bodyLoop).length : 0,
    preBlockCount: loopIndex >= 0 ? loopIndex : 0,
    postBlockCount: loopIndex >= 0 ? actions.length - loopIndex - 1 : 0,
    keyPressLines: keyPress,
    keyReleaseLines: keyRelease,
  };
}

const RESOURCE_PROBE =
  /UnitPower|GetPlayerAuraBySpellID|GetSpellCooldown|UnitAffectingCombat|UnitHealth|GetActiveHeroTalentSpec|GSEStore/;

/** Compute the structural metrics of a sequence model. */
export function sequenceMetrics(sequence: Sequence): SequenceMetrics {
  const versionEntries = Object.entries(sequence.Versions);
  const versions = versionEntries.map(([key, version]) => versionMetrics(key, version));

  const allLines: string[] = [];
  const allIds: number[] = [];
  const keyLines: string[] = [];
  for (const [, version] of versionEntries) {
    allLines.push(...macroLines(version.Actions));
    allIds.push(...spellBlockIds(version.Actions));
    if (Array.isArray(version.KeyPress))
      keyLines.push(...version.KeyPress.filter((l): l is string => typeof l === "string"));
    if (Array.isArray(version.KeyRelease))
      keyLines.push(...version.KeyRelease.filter((l): l is string => typeof l === "string"));
  }
  const lines = [...allLines, ...keyLines];
  const joined = lines.join("\n");

  const castLines = lines.filter((l) => /\/cast\s/i.test(l) && !/\/castsequence/i.test(l));
  const nameInCastText = castLines.filter((l) => {
    const m = CAST_TRAILING.exec(l);
    if (m === null) return false;
    const ref = (m[1] ?? "").trim();
    return ref.length > 0 && !/^\d+$/.test(ref); // a trailing bare name, not a numeric id
  }).length;

  const maxStepCount = versions.reduce((max, v) => Math.max(max, v.stepCount), 0);
  const maxBlockChars = versions.reduce((max, v) => Math.max(max, v.longestBlockChars), 0);

  return {
    name: typeof sequence.MetaData.Name === "string" ? sequence.MetaData.Name : "",
    specId: typeof sequence.MetaData.SpecID === "number" ? sequence.MetaData.SpecID : undefined,
    versionCount: versionEntries.length,
    versions,
    maxStepCount,
    overStepLimit: maxStepCount > 255,
    maxBlockChars,
    overBlockLimit: maxBlockChars > 255,
    commands: {
      cast: lines.filter((l) => /\/cast\s/i.test(l) && !/\/castsequence/i.test(l)).length,
      castsequence: lines.filter((l) => /\/castsequence/i.test(l)).length,
      use: lines.filter((l) => /\/use\b/i.test(l)).length,
      run: lines.filter((l) => /\/run\b/i.test(l)).length,
      targeting: lines.filter((l) => /\/target|@target|@cursor/i.test(l)).length,
      startattack: lines.filter((l) => /\/startattack/i.test(l)).length,
    },
    conditionals: {
      known: count(joined, /\[known:/gi),
      mod: count(joined, /\[mod:/gi),
      nochanneling: count(joined, /\[nochanneling/gi),
      talent: count(joined, /\[talent:/gi),
      cursor: count(joined, /@cursor/gi),
    },
    spellRefs: { structuredIdBlocks: allIds.length, nameInCastText },
    combatStateLua: {
      runLines: lines.filter((l) => /\/run\b/i.test(l)).length,
      auraOrResourceProbes: lines.filter((l) => RESOURCE_PROBE.test(l)).length,
    },
  };
}

export interface BenchmarkDelta {
  specId: number | undefined;
  corpusName: string;
  wizardName: string;
  /** Compiled step count on each side, and the wizard's headroom against 255. */
  stepCount: { corpus: number; wizard: number };
  blockChars: { corpus: number; wizard: number };
  /** Findings that describe what each side does that the other does not. */
  corpusOnly: string[];
  wizardOnly: string[];
}

/** Compare a corpus sequence's structure to the wizard's output for the same spec. */
export function compareToWizard(corpus: SequenceMetrics, wizard: SequenceMetrics): BenchmarkDelta {
  const corpusOnly: string[] = [];
  const wizardOnly: string[] = [];

  if (corpus.overStepLimit && !wizard.overStepLimit) {
    corpusOnly.push(
      `overruns the 255 compiled-step limit (${corpus.maxStepCount} steps) — a Lua error in game; the wizard is gated to ${wizard.maxStepCount}.`,
    );
  }
  if (corpus.overBlockLimit && !wizard.overBlockLimit) {
    corpusOnly.push(
      `has a block over 255 characters (${corpus.maxBlockChars}); the wizard's longest is ${wizard.maxBlockChars}.`,
    );
  }
  if (corpus.combatStateLua.runLines > 0 || corpus.combatStateLua.auraOrResourceProbes > 0) {
    corpusOnly.push(
      `embeds ${corpus.combatStateLua.runLines} /run line(s) and ${corpus.combatStateLua.auraOrResourceProbes} combat-state Lua probe(s) that no priority line consumes; the wizard emits none (GSE compiles the priority out of combat).`,
    );
  }
  if (corpus.spellRefs.nameInCastText > 0 && wizard.spellRefs.structuredIdBlocks > 0) {
    corpusOnly.push(
      `casts by spell name in ${corpus.spellRefs.nameInCastText} line(s); the wizard uses ${wizard.spellRefs.structuredIdBlocks} structured spell-id block(s) (locale- and rename-proof).`,
    );
  }
  if (corpus.conditionals.known > 0 && wizard.conditionals.known === 0) {
    corpusOnly.push(
      `[known:] -gates ${corpus.conditionals.known} line(s) explicitly; the wizard relies on the secure button skipping an unlearned spell-type step instead.`,
    );
  }
  if (corpus.commands.castsequence > 0 && wizard.commands.castsequence === 0) {
    corpusOnly.push(
      `uses /castsequence ${corpus.commands.castsequence} time(s); the wizard never does in a levelling body (it stalls on an unlearned spell).`,
    );
  }
  if (corpus.conditionals.talent > 0) {
    corpusOnly.push(
      `uses [talent:x/y] (removed in patch 10.0) ${corpus.conditionals.talent} time(s).`,
    );
  }

  if (
    wizard.versions.some((v) => v.stepCount > 0) &&
    wizard.spellRefs.structuredIdBlocks > 0 &&
    corpus.spellRefs.structuredIdBlocks === 0
  ) {
    wizardOnly.push(
      "models the body as structured spell-id steps (auto-skipped when unlearned), where the corpus uses macro-text /cast lines.",
    );
  }
  if (wizard.versionCount > corpus.versionCount) {
    wizardOnly.push(
      `ships ${wizard.versionCount} versions (e.g. single-target and AoE routes) where the corpus ships ${corpus.versionCount}.`,
    );
  }

  return {
    specId: corpus.specId,
    corpusName: corpus.name,
    wizardName: wizard.name,
    stepCount: { corpus: corpus.maxStepCount, wizard: wizard.maxStepCount },
    blockChars: { corpus: corpus.maxBlockChars, wizard: wizard.maxBlockChars },
    corpusOnly,
    wizardOnly,
  };
}

/** Guard: assert the model uses only known block types (else metrics under-count). */
export function usesOnlyKnownBlocks(sequence: Sequence): boolean {
  const ok = (block: GseBlock): boolean => {
    if (!isKnownBlockType(block.Type)) return false;
    if (block.Type === "Loop") {
      return Object.entries(block)
        .filter(([key]) => /^\d+$/.test(key))
        .every(([, value]) => ok(value as GseBlock));
    }
    return true;
  };
  return Object.values(sequence.Versions).every((v) => (v.Actions ?? []).every(ok));
}
