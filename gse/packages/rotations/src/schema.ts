import { z } from "zod";

import {
  ANY_LINE_BREAK,
  castsTrinketSlot,
  CURSOR_TARGET,
  FORMAT_CHARACTER,
  HIDDEN_LINE_BREAK,
  KNOWN_BY_NAME,
  macroPressedIds,
  namedArguments,
  nonCommandLines,
  TALENT_CONDITIONAL,
  TALENT_IN_GATE,
  usesNonTrinket,
} from "./macro";

/**
 * The rotation template schema — `docs/IMPLEMENTATION_PLAN.md` §7, with the
 * rules in `.claude/rules/wizard.md` and `docs/MACRO_CONVENTIONS.md` §5.
 *
 * A template is the input to the AIO wizard: an ordered priority of spell ids
 * for one spec, with provenance on every line, which the generator (M4-02)
 * filters by the player's level and compiles into GSE Versions.
 * `templates/README.md` explains every field.
 *
 * Two schemas:
 *
 * - `RotationTemplateSchema` is the format. Every rule that needs no game data
 *   lives here. `unlock` and `minTemplateLevel` are optional in it, so a draft
 *   whose unlocks are not resolved yet still parses.
 * - `ShippableTemplateSchema` is what ships (`parseTemplate`, `TEMPLATES`): the
 *   format plus a `minTemplateLevel` and an `unlock` on every line the
 *   generator filters by level. `templateSchemaWithSpellData` in
 *   `spell-data.ts` adds the checks against DB2 evidence, including that no
 *   pressed line names a passive spell.
 *
 * What the format refuses, because an author (or a model) can get it wrong:
 *
 * - **Hidden line breaks.** Macro text breaks lines with `\n` only; CR, VT,
 *   FF, U+0085, U+2028 and U+2029 are refused, and a gate has no line break.
 * - **Spell ids, never spell names**, on every command line of a raw macro
 *   and in every position that takes a name: cast and use commands,
 *   `#show`/`#showtooltip`, `/cancelaura`, and `known:` (ADR-0010).
 * - **`/cast 13` or `/cast 14`** (a trinket slot through `/cast`,
 *   `E_ITEM_VIA_CAST`) and **`/use` of anything but a trinket slot** (a spell
 *   id through `/use` is `E_SPELL_VIA_USE`; an item id belongs to one
 *   character, not a template).
 * - **No `/castsequence` outside a max-level opener.** A castsequence stalls
 *   forever on an unlearned spell; plain `/cast` is skipped instead. An opener
 *   is allowed only when every spell in it is known at the level cap and no
 *   spender shares it with a builder or filler.
 * - **No talent conditional with any prefix** (`[talent:x/y]`,
 *   `[notalent:x/y]`; removed in patch 10.0) in a line or a gate, and no `;`
 *   in a gate, which is one conditional group.
 * - **No ground targeting outside a stub line**: `@cursor` or `target=cursor`
 *   in a raw line or a gate is refused, and so is `atCursor` on an `aoe` or
 *   `cooldowns` line. A ground-targeted spell is a `stub` line with
 *   `atCursor: true`; it cannot take a body spell's place (`swapFor`).
 * - **A stub needs a sequence without macro-type blocks**: a template with
 *   `stub` lines has no `everyClick` and no `cooldowns` lines, because the
 *   stub's `/click` target must contain no macro-type blocks
 *   (`E_CLICK_INTO_MACRO_BLOCKS`). The stub macro fits in 255 characters with
 *   `#showtooltip`, `/click ` and a 32-character sequence name.
 * - **Provenance on every line.** A line from a SimulationCraft APL or a GSE
 *   sample cites `path@sha#Lnn`; a wowlazymacros line cites an https URL on
 *   `wowlazymacros.com`; either is listed in the template's `sources`. A line
 *   with one fact still to confirm carries `verify: true` and a `verifyReason`.
 * - **Nothing both pressed and excluded**, including through `/use`.
 * - **A floor a character can use**: a template whose every body line unlocks
 *   above `minTemplateLevel + 10`, or only by talent, is refused.
 *
 * How a line unlocks is `unlock`: `{ kind: "level", level }` for a spell the
 * character learns at a level, or `{ kind: "talent", traitNodeId,
 * spentRequired?, traitCurrencyId?, granted?, grantedVia? }` for a talent-tree
 * node. A point count always names its currency. A talent line has no level;
 * the generator (M4-02) labels a granted node "granted by the spec" and any
 * other talent line "talent: skipped until you learn it".
 *
 * A template describes an order and an intent. GSE cannot read cooldowns,
 * resources, buffs, health or enemy count, so nothing here is a condition the
 * sequence evaluates in combat; `note`, `reason` and `why` say so in words.
 */

/**
 * Where a line came from.
 *
 * - `author` — hand-written and reasoned in the line's `note`.
 * - `gse-sample` — the shape comes from a GSE sample macro (cited, never copied).
 * - `simc-apl` — the position comes from a SimulationCraft action priority list.
 * - `wowlazymacros` — from a wowlazymacros.com post, cited by its https URL.
 * - `verify` — drafted, not yet checked against any source.
 */
export const PROVENANCE = ["author", "gse-sample", "simc-apl", "wowlazymacros", "verify"] as const;
export const ProvenanceSchema = z.enum(PROVENANCE);
export type Provenance = z.infer<typeof ProvenanceSchema>;

/**
 * What a line is for. Advisory, except that an opener may not mix a spender
 * with a builder or filler, and a `burst` body line explains why
 * `W_COOLDOWN_NO_COMBAT` does not apply to it.
 */
export const ROLES = [
  "builder",
  "spender",
  "filler",
  "maintenance",
  "burst",
  "utility",
  "pet",
] as const;
export const RoleSchema = z.enum(ROLES);
export type Role = z.infer<typeof RoleSchema>;

/** Situational tags the wizard filters on. */
export const TAGS = ["st", "aoe", "cleave", "execute", "opener", "movement", "defensive"] as const;
export const TagSchema = z.enum(TAGS);

/** How far a template has been taken. A `placeholder` is scaffolding, not a rotation. */
export const TemplateStatusSchema = z.enum(["placeholder", "draft", "verified"]);
export type TemplateStatus = z.infer<typeof TemplateStatusSchema>;

/**
 * The maximum character level per game version, which an opener is gated to.
 *
 * `12.1.0` → 90: SimulationCraft `engine/config.hpp@f8352efc#L176`
 * (`midnight` branch). This belongs to `@gse/wow-data` once M3-01 generates
 * versioned data; until then it lives here, next to the rules that read it.
 */
export const LEVEL_CAP: Readonly<Record<string, number>> = { "12.1.0": 90 };

/** The lowest `minTemplateLevel`: a level 1–9 character is on an Initial spec and gets no bundle. */
export const MIN_TEMPLATE_LEVEL = 10;

/** How far above its floor a template's first usable body line may unlock. */
export const FLOOR_REACH = 10;

/** WoW's limit on one macro's text. */
export const MACRO_TEXT_LIMIT = 255;

/** The sequence-name length the stub budget allows for `/click <name>`; the generator re-checks with the real name. */
export const STUB_NAME_ALLOWANCE = 32;

/**
 * A per-line citation: `path@sha`, optionally with `#Lnn` or `#Lnn-Lmm`.
 * e.g. `engine/class_modules/apl/apl_paladin.cpp@f8352efc#L49`.
 */
export const SOURCE_REF = /^([A-Za-z0-9_./-]+)@([0-9a-f]{7,40})(?:#L(\d+)(?:-L(\d+))?)?$/;

/** Split a per-line citation into `path@sha` and its parts, or `undefined` when malformed. */
export function parseSourceRef(
  ref: string,
): { path: string; sha: string; pathAtSha: string } | undefined {
  const match = SOURCE_REF.exec(ref);
  if (!match) return undefined;
  const path = match[1] ?? "";
  const sha = match[2] ?? "";
  return { path, sha, pathAtSha: `${path}@${sha}` };
}

const URL_CHAR = "(?:[A-Za-z0-9\\-._~!$&()*+,;=:@/]|%[0-9A-Fa-f]{2})";

/**
 * An https URL on the host `wowlazymacros.com` and nowhere else: no other
 * scheme, no subdomain or look-alike host, no user info, no port, no
 * whitespace, quotes or backslashes.
 */
export const WOWLAZYMACROS_URL = new RegExp(
  `^https://wowlazymacros\\.com(?:/${URL_CHAR}*)?(?:\\?(?:${URL_CHAR}|\\?)*)?(?:#(?:${URL_CHAR}|\\?)*)?$`,
);

/** True when a `wowlazymacros` source is an https URL on wowlazymacros.com. */
export function isWowlazymacrosUrl(value: string): boolean {
  return value.length <= 500 && WOWLAZYMACROS_URL.test(value);
}

const TALENT_MESSAGE =
  "talent conditionals ([talent:x/y], [notalent:x/y]) were removed in patch 10.0; use [known:<spellID>]";
const CURSOR_MESSAGE =
  "ground targeting (@cursor or target=cursor) belongs on a stub line with atCursor: true, never in raw text or a gate";
const KNOWN_MESSAGE = "known: takes a numeric spell id, never a spell name";

const SpellIdSchema = z.number().int().positive();

/** A spell the character learns at a level: the DB2 learn level. */
export const LevelUnlockSchema = z.strictObject({
  kind: z.literal("level"),
  level: z.number().int().min(1),
});

/**
 * A talent-tree node. `traitNodeId` names the node in DB2 `TraitNode`;
 * `spentRequired` is the largest `TraitCond` CondType 0 point gate on it and
 * `traitCurrencyId` the currency that gate counts (both absent when it has
 * none); `granted` is true when a CondType 2 condition grants the node to the
 * spec. `grantedVia` names the spell that sits on a granted node when the
 * line presses a different, active spell (the node's spell is a passive). A
 * talent has no learn level.
 */
export const TalentUnlockSchema = z.strictObject({
  kind: z.literal("talent"),
  traitNodeId: z.number().int().positive(),
  spentRequired: z.number().int().positive().optional(),
  traitCurrencyId: z.number().int().positive().optional(),
  granted: z.boolean().optional(),
  grantedVia: SpellIdSchema.optional(),
});

export const UnlockSchema = z.discriminatedUnion("kind", [LevelUnlockSchema, TalentUnlockSchema]);
export type Unlock = z.infer<typeof UnlockSchema>;

/** Why an unlock is malformed on its own, without game data. */
export function unlockShapeIssues(unlock: Unlock): { key: string; message: string }[] {
  if (unlock.kind === "level") return [];
  const issues: { key: string; message: string }[] = [];
  if (unlock.spentRequired !== undefined && unlock.traitCurrencyId === undefined) {
    issues.push({
      key: "traitCurrencyId",
      message: "a point count names its currency: spentRequired needs traitCurrencyId",
    });
  }
  if (unlock.spentRequired === undefined && unlock.traitCurrencyId !== undefined) {
    issues.push({
      key: "traitCurrencyId",
      message: "traitCurrencyId is only meaningful with spentRequired",
    });
  }
  if (unlock.grantedVia !== undefined && unlock.granted !== true) {
    issues.push({
      key: "grantedVia",
      message: "grantedVia names the spell on a granted node: it needs granted: true",
    });
  }
  return issues;
}

/** Fields every line carries: where it came from, and whether a fact in it is still unconfirmed. */
const lineMetaShape = {
  provenance: ProvenanceSchema,
  /**
   * `path@sha#Lnn` for `simc-apl` and `gse-sample` (required), an https URL
   * on wowlazymacros.com for `wowlazymacros` (required), or an optional
   * `path@sha` cross-reference on any other line.
   */
  source: z.string().min(1).max(500).optional(),
  note: z.string().min(1).optional(),
  /** A sourced line with one named fact a human still has to confirm. */
  verify: z.boolean().optional(),
  /** One line: which fact, and why it is not settled. Required when `verify` is true. */
  verifyReason: z.string().min(1).optional(),
};

/** A macro gate written without brackets, e.g. `mod:alt,combat`. One conditional group, one line. */
function gateSchema() {
  return z
    .string()
    .min(1)
    .max(120)
    .refine((gate) => !ANY_LINE_BREAK.test(gate), { message: "a gate is one line: no line breaks" })
    .refine((gate) => !FORMAT_CHARACTER.test(gate), { message: FORMAT_MESSAGE })
    .refine((gate) => !/[[\]]/.test(gate), { message: "write the gate without brackets" })
    .refine((gate) => !gate.includes(";"), {
      message: "a gate is one conditional group: no ';'",
    })
    .refine((gate) => !TALENT_IN_GATE.test(gate), { message: TALENT_MESSAGE })
    .refine((gate) => !KNOWN_BY_NAME.test(gate), { message: KNOWN_MESSAGE })
    .refine((gate) => !CURSOR_TARGET.test(gate), { message: CURSOR_MESSAGE });
}

const FORMAT_MESSAGE =
  "macro text has no Unicode format character (category Cf, e.g. U+200B, U+FEFF): it renders as nothing and can hide text";

/**
 * A raw macro line for the Repeat block, e.g. `/startattack`. Spell casts
 * belong in `priority`, as ids; a raw line that does cast names the spell by
 * id on every one of its command lines.
 */
export const EveryClickLineSchema = z.strictObject({
  line: z
    .string()
    .min(1)
    .max(MACRO_TEXT_LIMIT, "a GSE block is limited to 255 macro characters")
    .refine((line) => !HIDDEN_LINE_BREAK.test(line), {
      message:
        "macro text breaks lines with \\n only: CR, VT, FF, U+0085, U+2028 and U+2029 can hide a command",
    })
    .refine((line) => !FORMAT_CHARACTER.test(line), { message: FORMAT_MESSAGE })
    .refine((line) => nonCommandLines(line).length === 0, {
      message:
        "every line of macro text is a /command, a #show or #showtooltip directive, a -- comment or an =variable call; plain text is not run",
    })
    .refine((line) => !/\/castsequence\b/i.test(line), {
      message:
        "/castsequence stalls forever on an unlearned spell; use plain /cast, which is skipped",
    })
    .refine((line) => !TALENT_CONDITIONAL.test(line), { message: TALENT_MESSAGE })
    .refine((line) => !KNOWN_BY_NAME.test(line), { message: KNOWN_MESSAGE })
    .refine((line) => !CURSOR_TARGET.test(line), { message: CURSOR_MESSAGE })
    .refine((line) => namedArguments(line).length === 0, {
      message: "a macro line names spells and items by id, never by name, on every command line",
    })
    .refine((line) => !castsTrinketSlot(line), {
      message: "/cast 13 or /cast 14 uses a trinket slot through /cast (E_ITEM_VIA_CAST); use /use",
    })
    .refine((line) => !usesNonTrinket(line), {
      message:
        "/use names a trinket slot (13 or 14) in a template; a spell id through /use is E_SPELL_VIA_USE, and an item id belongs to one character",
    }),
  ...lineMetaShape,
});

export const PriorityLineSchema = z.strictObject({
  spellId: SpellIdSchema,
  role: RoleSchema,
  tags: z.array(TagSchema).default([]),
  /** How the spell unlocks. Required in a shipped template. */
  unlock: UnlockSchema.optional(),
  ...lineMetaShape,
});

export const AoeLineSchema = z.strictObject({
  spellId: SpellIdSchema,
  role: RoleSchema,
  /**
   * The single-target priority spell this stands in for in the AoE variant.
   * Absent: the line goes to the top of the AoE variant (and leaves its
   * single-target position, if it has one).
   */
  swapFor: SpellIdSchema.optional(),
  unlock: UnlockSchema.optional(),
  /** Refused when true: a ground-targeted spell is a `stub` line, never a body line or a swap. */
  atCursor: z.boolean().optional(),
  ...lineMetaShape,
});

export const CooldownLineSchema = z.strictObject({
  spellId: SpellIdSchema,
  /**
   * The macro conditional that gates it, e.g. `mod:alt,combat`, written
   * without brackets. A gate is a key the player holds or a state the macro
   * system can see; it is not a reaction to cooldowns, buffs or resources,
   * which GSE cannot read.
   */
  gate: gateSchema().optional(),
  /**
   * True when the wizard's cooldown setting decides whether the line is
   * emitted. When emitted, a cooldowns line is an extra Priority child after
   * the body, never a Repeat block.
   */
  behindCooldownSetting: z.boolean().default(false),
  /** Why it is gated, in words the player reads. */
  reason: z.string().min(1),
  unlock: UnlockSchema.optional(),
  /** Refused when true: a ground-targeted cooldown is a `stub` line. */
  atCursor: z.boolean().optional(),
  ...lineMetaShape,
});

/**
 * One line of the optional stub `/macro`, emitted in array order before the
 * stub's `/click <sequence>` (`docs/MACRO_CONVENTIONS.md` §5.2). The player
 * reads the modifier and decides; the sequence never sees it.
 */
export const StubLineSchema = z.strictObject({
  spellId: SpellIdSchema,
  role: RoleSchema,
  tags: z.array(TagSchema).default([]),
  /**
   * Written without brackets. Names the player-read modifier
   * (`mod:shift`, `mod:ctrl` or `mod:alt`) and `nochanneling`; the generator
   * adds `@cursor` when `atCursor` is true.
   */
  gate: gateSchema()
    .refine((gate) => /(?:^|,)\s*mod(?:ifier)?:(?:shift|ctrl|alt)\s*(?:,|$)/i.test(gate), {
      message: "a stub line names the modifier the player holds: mod:shift, mod:ctrl or mod:alt",
    })
    .refine((gate) => /(?:^|,)\s*nochanneling\s*(?:,|$)/i.test(gate), {
      message: "a stub line carries nochanneling so it does not clip a channel",
    }),
  /** Ground-targeted: emitted with `@cursor`. */
  atCursor: z.boolean().optional(),
  behindCooldownSetting: z.boolean().default(false),
  /** What the modifier does, in words the player reads. */
  reason: z.string().min(1),
  unlock: UnlockSchema.optional(),
  ...lineMetaShape,
});

export const ExcludedLineSchema = z.strictObject({
  spellId: SpellIdSchema,
  /** Why this spell is never in a one-button sequence, e.g. "interrupt". */
  why: z.string().min(1),
  ...lineMetaShape,
});

export const OpenerSpellSchema = z.strictObject({
  spellId: SpellIdSchema,
  role: RoleSchema,
  /**
   * Must be known at the level cap: a level unlock at or below it, or a
   * granted talent. Optional in the input type only so the template-level
   * check can refuse its absence with a message; a spell without it is refused.
   */
  unlock: UnlockSchema.optional(),
  /** Refused: the old per-spell level, replaced by `unlock`. */
  minLevel: z.number().int().optional(),
  ...lineMetaShape,
});

/**
 * A max-level opening `/castsequence reset=combat`, compiled as the first body
 * line. The generator builds the line from `spells`; there is no raw text.
 */
export const OpenerSchema = z.strictObject({
  reset: z.literal("combat"),
  /** Must equal `LEVEL_CAP[gameVersion]`: an opener never reaches a levelling bundle. */
  minLevel: z.number().int().min(1),
  spells: z.array(OpenerSpellSchema).min(2),
  ...lineMetaShape,
});

/** A sentence for the bundle's activation guide, with provenance like any line. */
export const ActivationNoteSchema = z.strictObject({
  text: z.string().min(1),
  ...lineMetaShape,
});

export type StubLine = z.infer<typeof StubLineSchema>;

/** The text of one stub line as the generator emits it: `/cast [<gate>(,@cursor)] <id>`. */
export function stubLineText(line: Pick<StubLine, "gate" | "atCursor" | "spellId">): string {
  return `/cast [${line.gate}${line.atCursor === true ? ",@cursor" : ""}] ${line.spellId}`;
}

/**
 * The stub macro's length with every line the generator may emit: a bare
 * `#showtooltip`, each stub line, and `/click ` with a
 * `STUB_NAME_ALLOWANCE`-character sequence name, joined by `\n`.
 */
export function stubMacroLength(
  stub: readonly Pick<StubLine, "gate" | "atCursor" | "spellId">[],
): number {
  return [
    "#showtooltip",
    ...stub.map(stubLineText),
    `/click ${"x".repeat(STUB_NAME_ALLOWANCE)}`,
  ].join("\n").length;
}

interface LineMeta {
  provenance: Provenance;
  source?: string | undefined;
  verify?: boolean | undefined;
  verifyReason?: string | undefined;
}

type Path = (string | number)[];

const unlocksWithinReach = (unlock: Unlock | undefined, floor: number): boolean =>
  unlock?.kind === "level" && unlock.level <= floor + FLOOR_REACH;

export const RotationTemplateSchema = z
  .strictObject({
    specId: z.number().int().positive(),
    /** The `@gse/wow-data` game version this template was authored against. */
    gameVersion: z.string().min(1),
    author: z.string().min(1),
    /**
     * Every source consulted, one per entry, prefixed by its provenance:
     * `"simc-apl: engine/class_modules/apl/apl_paladin.cpp@f8352efc …"`,
     * `"wowlazymacros: https://wowlazymacros.com/t/… (…)"`.
     */
    sources: z.array(z.string().min(1)),
    status: TemplateStatusSchema.default("draft"),
    /** `GSEOptions.msClickRate` this template assumes, in milliseconds. */
    clickRate: z.number().int().positive().default(250),
    /**
     * The lowest character level the template is for (10 or more). Required
     * in a shipped template. A level 1–9 character is on an Initial spec and
     * gets no bundle.
     */
    minTemplateLevel: z.number().int().min(MIN_TEMPLATE_LEVEL).optional(),
    /** Raw macro lines for the sequence's Repeat block (Interval 2; see templates/README.md). */
    everyClick: z.array(EveryClickLineSchema).default([]),
    priority: z.array(PriorityLineSchema),
    aoe: z.array(AoeLineSchema).default([]),
    cooldowns: z.array(CooldownLineSchema).default([]),
    stub: z.array(StubLineSchema).default([]),
    excluded: z.array(ExcludedLineSchema).default([]),
    /** A max-level opening sequence, when the spec has one that can be encoded safely. */
    opener: OpenerSchema.nullable().default(null),
    activationNotes: z.array(ActivationNoteSchema).default([]),
    notes: z.string().optional(),
  })
  .superRefine((template, ctx) => {
    const issue = (path: Path, message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };

    // Provenance and verify, on every line.
    const lines: [LineMeta, Path][] = [
      ...template.everyClick.map((line, i): [LineMeta, Path] => [line, ["everyClick", i]]),
      ...template.priority.map((line, i): [LineMeta, Path] => [line, ["priority", i]]),
      ...template.aoe.map((line, i): [LineMeta, Path] => [line, ["aoe", i]]),
      ...template.cooldowns.map((line, i): [LineMeta, Path] => [line, ["cooldowns", i]]),
      ...template.stub.map((line, i): [LineMeta, Path] => [line, ["stub", i]]),
      ...template.excluded.map((line, i): [LineMeta, Path] => [line, ["excluded", i]]),
      ...template.activationNotes.map((line, i): [LineMeta, Path] => [
        line,
        ["activationNotes", i],
      ]),
    ];
    if (template.opener !== null) {
      lines.push([template.opener, ["opener"]]);
      template.opener.spells.forEach((line, i) => lines.push([line, ["opener", "spells", i]]));
    }
    for (const [line, path] of lines) {
      if (line.provenance === "simc-apl" || line.provenance === "gse-sample") {
        if (line.source === undefined) {
          issue([...path, "source"], `a ${line.provenance} line cites its source as path@sha#Lnn`);
        } else {
          const ref = parseSourceRef(line.source);
          if (ref === undefined) {
            issue(
              [...path, "source"],
              "a source is cited as path@sha, optionally with #Lnn or #Lnn-Lmm",
            );
          } else {
            const prefix = `${line.provenance}: ${ref.pathAtSha}`;
            if (!template.sources.some((source) => source.startsWith(prefix))) {
              issue(
                [...path, "source"],
                `${ref.pathAtSha} is not listed in sources as "${prefix}"`,
              );
            }
          }
        }
      } else if (line.provenance === "wowlazymacros") {
        if (line.source === undefined) {
          issue([...path, "source"], "a wowlazymacros line cites its source as an https URL");
        } else if (!isWowlazymacrosUrl(line.source)) {
          issue(
            [...path, "source"],
            "a wowlazymacros source is an https URL on wowlazymacros.com and no other host",
          );
        } else {
          const prefix = `wowlazymacros: ${line.source}`;
          if (!template.sources.some((source) => source.startsWith(prefix))) {
            issue([...path, "source"], `${line.source} is not listed in sources as "${prefix}"`);
          }
        }
      } else if (line.source !== undefined && parseSourceRef(line.source) === undefined) {
        issue(
          [...path, "source"],
          "a source is cited as path@sha, optionally with #Lnn or #Lnn-Lmm",
        );
      }
      if (line.verify === true && line.verifyReason === undefined) {
        issue([...path, "verifyReason"], "verify: true needs a one-line verifyReason");
      }
      if (line.verify !== true && line.verifyReason !== undefined) {
        issue([...path, "verify"], "verifyReason is only meaningful with verify: true");
      }
    }

    // Unlock shape, on every line that carries one.
    const unlockLines: [{ unlock?: Unlock | undefined }, Path][] = [
      ...template.priority.map((line, i): [typeof line, Path] => [line, ["priority", i]]),
      ...template.aoe.map((line, i): [typeof line, Path] => [line, ["aoe", i]]),
      ...template.cooldowns.map((line, i): [typeof line, Path] => [line, ["cooldowns", i]]),
      ...template.stub.map((line, i): [typeof line, Path] => [line, ["stub", i]]),
      ...(template.opener?.spells ?? []).map((line, i): [typeof line, Path] => [
        line,
        ["opener", "spells", i],
      ]),
    ];
    for (const [line, path] of unlockLines) {
      if (line.unlock === undefined) continue;
      for (const { key, message } of unlockShapeIssues(line.unlock)) {
        issue([...path, "unlock", key], message);
      }
    }

    // A burst spell in the body says why W_COOLDOWN_NO_COMBAT does not apply.
    const bodyLines: [{ role: Role; note?: string | undefined }, Path][] = [
      ...template.priority.map((line, i): [typeof line, Path] => [line, ["priority", i]]),
      ...template.aoe.map((line, i): [typeof line, Path] => [line, ["aoe", i]]),
    ];
    for (const [line, path] of bodyLines) {
      if (line.role === "burst" && !(line.note ?? "").includes("W_COOLDOWN_NO_COMBAT")) {
        issue(
          [...path, "note"],
          "a burst line in the body has no [combat] gate; its note says why W_COOLDOWN_NO_COMBAT does not apply",
        );
      }
    }

    // Where each spell id is pressed.
    const pressed = new Map<number, Path>();
    const press = (spellId: number, path: Path): void => {
      if (!pressed.has(spellId)) pressed.set(spellId, path);
    };

    const priorityIds = new Set<number>();
    template.priority.forEach((line, i) => {
      if (priorityIds.has(line.spellId)) {
        issue(["priority", i, "spellId"], `spell ${line.spellId} appears twice in priority`);
      }
      priorityIds.add(line.spellId);
      press(line.spellId, ["priority", i]);
    });

    const aoeIds = new Set<number>();
    template.aoe.forEach((line, i) => {
      if (aoeIds.has(line.spellId)) {
        issue(["aoe", i, "spellId"], `spell ${line.spellId} appears twice in aoe`);
      }
      aoeIds.add(line.spellId);
      if (line.atCursor === true && line.swapFor !== undefined) {
        issue(
          ["aoe", i, "swapFor"],
          "swapFor on an atCursor line: a ground-targeted spell cannot take a body spell's place; remove the swap target from the body for the AoE route and emit a stub line with atCursor: true",
        );
      } else if (line.atCursor === true) {
        issue(
          ["aoe", i, "atCursor"],
          "an atCursor spell is never a body line; make it a stub line with atCursor: true",
        );
      }
      if (line.swapFor !== undefined && !priorityIds.has(line.swapFor)) {
        issue(["aoe", i, "swapFor"], `swapFor ${line.swapFor} is not a priority spell`);
      }
      press(line.spellId, ["aoe", i]);
    });

    const cooldownIds = new Set<number>();
    template.cooldowns.forEach((line, i) => {
      if (cooldownIds.has(line.spellId) || priorityIds.has(line.spellId)) {
        issue(
          ["cooldowns", i, "spellId"],
          `spell ${line.spellId} is already in priority or cooldowns`,
        );
      }
      cooldownIds.add(line.spellId);
      if (line.atCursor === true) {
        issue(
          ["cooldowns", i, "atCursor"],
          "an atCursor cooldown is never a sequence line; make it a stub line with atCursor: true",
        );
      }
      press(line.spellId, ["cooldowns", i]);
    });

    const stubIds = new Set<number>();
    template.stub.forEach((line, i) => {
      if (
        stubIds.has(line.spellId) ||
        priorityIds.has(line.spellId) ||
        aoeIds.has(line.spellId) ||
        cooldownIds.has(line.spellId)
      ) {
        issue(
          ["stub", i, "spellId"],
          `spell ${line.spellId} is already a stub, priority, aoe or cooldowns line`,
        );
      }
      stubIds.add(line.spellId);
      press(line.spellId, ["stub", i]);
    });
    if (template.stub.length > 0) {
      if (template.everyClick.length > 0) {
        issue(
          ["everyClick"],
          "a template with stub lines has no everyClick lines: they compile to macro-type blocks, and the stub's /click target must contain none (E_CLICK_INTO_MACRO_BLOCKS)",
        );
      }
      if (template.cooldowns.length > 0) {
        issue(
          ["cooldowns"],
          "a template with stub lines puts its gated cooldowns in the stub: a gated sequence line is a macro-type block, and the stub's /click target must contain none (E_CLICK_INTO_MACRO_BLOCKS)",
        );
      }
      const length = stubMacroLength(template.stub);
      if (length > MACRO_TEXT_LIMIT) {
        issue(
          ["stub"],
          `the stub macro would be ${length} characters with #showtooltip, its lines and /click with a ${STUB_NAME_ALLOWANCE}-character sequence name; the limit is ${MACRO_TEXT_LIMIT}`,
        );
      }
    }

    template.everyClick.forEach((line, i) => {
      for (const spellId of macroPressedIds(line.line)) press(spellId, ["everyClick", i]);
    });

    const cap = LEVEL_CAP[template.gameVersion];
    if (template.opener !== null) {
      const opener = template.opener;
      opener.spells.forEach((line, i) => press(line.spellId, ["opener", "spells", i]));
      if (cap === undefined) {
        issue(
          ["opener"],
          `no level cap is recorded for game version ${template.gameVersion}; an opener is max-level only`,
        );
      } else {
        if (opener.minLevel !== cap) {
          issue(["opener", "minLevel"], `an opener is max-level only: minLevel must be ${cap}`);
        }
        opener.spells.forEach((line, i) => {
          if (line.minLevel !== undefined) {
            issue(
              ["opener", "spells", i, "minLevel"],
              "an opener spell's minLevel was replaced by unlock",
            );
          }
          if (line.unlock === undefined) {
            issue(
              ["opener", "spells", i, "unlock"],
              `every opener spell names its unlock, and it must be known at the level cap (${cap}): /castsequence stalls forever on an unlearned spell`,
            );
            return;
          }
          const known =
            line.unlock.kind === "level" ? line.unlock.level <= cap : line.unlock.granted === true;
          if (!known) {
            issue(
              ["opener", "spells", i, "unlock"],
              `every opener spell must be known at the level cap (${cap}): a level unlock at or below it, or a granted talent. /castsequence stalls forever on an unlearned spell`,
            );
          }
        });
      }
      const roles = new Set(opener.spells.map((line) => line.role));
      if (roles.has("spender") && (roles.has("builder") || roles.has("filler"))) {
        issue(
          ["opener", "spells"],
          "an opener must not mix builders and spenders, or fillers and spenders, in one castsequence",
        );
      }
    }

    const excludedIds = new Set<number>();
    template.excluded.forEach((line, i) => {
      if (excludedIds.has(line.spellId)) {
        issue(["excluded", i, "spellId"], `spell ${line.spellId} appears twice in excluded`);
      }
      excludedIds.add(line.spellId);
      const where = pressed.get(line.spellId);
      if (where !== undefined) {
        issue(
          ["excluded", i, "spellId"],
          `spell ${line.spellId} is excluded but pressed at ${where.join(".")}`,
        );
      }
    });

    // The floor.
    if (template.minTemplateLevel !== undefined) {
      const floor = template.minTemplateLevel;
      if (cap !== undefined && floor > cap) {
        issue(["minTemplateLevel"], `minTemplateLevel ${floor} is above the level cap (${cap})`);
      }
      if (
        template.priority.length > 0 &&
        template.priority.every((line) => line.unlock !== undefined) &&
        !template.priority.some((line) => unlocksWithinReach(line.unlock, floor))
      ) {
        issue(
          ["priority"],
          `every body line unlocks above minTemplateLevel + ${FLOOR_REACH} (${floor + FLOOR_REACH}) or only by talent: a character at the floor would press nothing`,
        );
      }
    }
  });

const LEVEL_FILTERED_GROUPS = ["priority", "aoe", "cooldowns", "stub"] as const;

/**
 * What ships: the format, plus a `minTemplateLevel` and an `unlock` on every
 * line the generator filters by level. `parseTemplate` and `TEMPLATES` use it.
 */
export const ShippableTemplateSchema = RotationTemplateSchema.superRefine((template, ctx) => {
  if (template.minTemplateLevel === undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["minTemplateLevel"],
      message: `a shipped template names its floor, minTemplateLevel (${MIN_TEMPLATE_LEVEL} or more)`,
    });
  }
  for (const group of LEVEL_FILTERED_GROUPS) {
    const groupLines: readonly { unlock?: Unlock | undefined }[] = template[group];
    groupLines.forEach((line, i) => {
      if (line.unlock === undefined) {
        ctx.addIssue({
          code: "custom",
          path: [group, i, "unlock"],
          message:
            'a shipped line says how it unlocks: { kind: "level", level } or { kind: "talent", traitNodeId }',
        });
      }
    });
  }
});

export type RotationTemplate = z.infer<typeof RotationTemplateSchema>;
export type RotationTemplateInput = z.input<typeof RotationTemplateSchema>;
export type PriorityLine = z.infer<typeof PriorityLineSchema>;
export type AoeLine = z.infer<typeof AoeLineSchema>;
export type CooldownLine = z.infer<typeof CooldownLineSchema>;
export type EveryClickLine = z.infer<typeof EveryClickLineSchema>;
export type ExcludedLine = z.infer<typeof ExcludedLineSchema>;
export type Opener = z.infer<typeof OpenerSchema>;

/** Parse a shipped template, throwing a Zod error that names the offending line. */
export function parseTemplate(value: unknown): RotationTemplate {
  return ShippableTemplateSchema.parse(value);
}
