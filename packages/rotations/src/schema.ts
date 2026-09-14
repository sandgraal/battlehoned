import { z } from "zod";

/**
 * The rotation template schema — `docs/IMPLEMENTATION_PLAN.md` §7.
 *
 * A template is the input to the AIO wizard: an ordered priority of spell ids
 * for one spec, with provenance on every line, which the generator filters by
 * the player's level using `@gse/wow-data` unlock levels and then compiles
 * into GSE Versions.
 *
 * Two things the schema enforces that are easy to get wrong:
 *
 * - **Spell ids, never spell names.** Names break across locales and talent
 *   renames, and the GSE editor itself stores ids (`AGENTS.md`).
 * - **No `/castsequence` in a raw line.** A castsequence stalls forever on an
 *   unlearned spell, which is exactly the case a levelling bundle exists to
 *   survive; plain `/cast` is skipped instead. This is the whole levelling
 *   strategy, so the schema refuses the line rather than trusting an author.
 */

/** Where a line came from. `verify` means "drafted, not yet confirmed against a source". */
export const PROVENANCE = ["author", "gse-sample", "simc-apl", "verify"] as const;
export const ProvenanceSchema = z.enum(PROVENANCE);
export type Provenance = z.infer<typeof ProvenanceSchema>;

/** What a line is for. Advisory: it drives ordering hints and the activation guide. */
export const ROLES = [
  "builder",
  "spender",
  "filler",
  "maintenance",
  "cooldown",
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

const SpellIdSchema = z.number().int().positive();

/**
 * A raw macro line that runs on every click, e.g. `/startattack`.
 * Spell casts belong in `priority`, as ids.
 */
export const EveryClickLineSchema = z.strictObject({
  line: z
    .string()
    .min(1)
    .max(255, "a GSE block is limited to 255 macro characters")
    .refine((line) => !/^\s*\/castsequence\b/i.test(line), {
      message:
        "/castsequence stalls forever on an unlearned spell; use plain /cast, which is skipped",
    }),
  provenance: ProvenanceSchema,
  note: z.string().optional(),
});

export const PriorityLineSchema = z.strictObject({
  spellId: SpellIdSchema,
  role: RoleSchema,
  tags: z.array(TagSchema).default([]),
  provenance: ProvenanceSchema,
  /** Resolved from `@gse/wow-data` when absent. */
  minLevel: z.number().int().min(1).optional(),
  note: z.string().optional(),
});

export const AoeLineSchema = z.strictObject({
  spellId: SpellIdSchema,
  role: RoleSchema,
  provenance: ProvenanceSchema,
  /** The single-target spell this replaces in the AoE variant. */
  swapFor: SpellIdSchema.optional(),
  minLevel: z.number().int().min(1).optional(),
  note: z.string().optional(),
});

export const CooldownLineSchema = z.strictObject({
  spellId: SpellIdSchema,
  provenance: ProvenanceSchema,
  /**
   * The macro conditional that gates it, e.g. `mod:alt`, `nomod`. A gate is a
   * key the player holds; it is not a reaction to combat state, which GSE
   * cannot read.
   */
  gate: z.string().max(120).optional(),
  /** True when the cooldown belongs behind the wizard's cooldown toggle. */
  toggle: z.boolean().default(false),
  reason: z.string().optional(),
  minLevel: z.number().int().min(1).optional(),
});

export const ExcludedLineSchema = z.strictObject({
  spellId: SpellIdSchema,
  /** Why this spell must never be in a one-button sequence, e.g. "interrupt". */
  why: z.string().min(1),
});

export const RotationTemplateSchema = z
  .strictObject({
    specId: z.number().int().positive(),
    /** The `@gse/wow-data` game version this template was authored against. */
    gameVersion: z.string().min(1),
    author: z.string().min(1),
    /** Every source consulted, e.g. `"simc-apl: engine/class_modules/apl/paladin.cpp@<sha>"`. */
    sources: z.array(z.string().min(1)),
    status: TemplateStatusSchema.default("draft"),
    /** `GSEOptions.msClickRate` this template assumes, in milliseconds. */
    clickRate: z.number().int().positive().default(250),
    everyClick: z.array(EveryClickLineSchema).default([]),
    priority: z.array(PriorityLineSchema),
    aoe: z.array(AoeLineSchema).default([]),
    cooldowns: z.array(CooldownLineSchema).default([]),
    excluded: z.array(ExcludedLineSchema).default([]),
    /** An opening sequence, when the spec has one worth encoding. */
    opener: z.array(PriorityLineSchema).nullable().default(null),
    notes: z.string().optional(),
  })
  .superRefine((template, ctx) => {
    const excluded = new Set(template.excluded.map((line) => line.spellId));
    const seen = new Set<number>();
    for (const [index, line] of template.priority.entries()) {
      if (excluded.has(line.spellId)) {
        ctx.addIssue({
          code: "custom",
          path: ["priority", index, "spellId"],
          message: `spell ${line.spellId} is in both priority and excluded`,
        });
      }
      if (seen.has(line.spellId)) {
        ctx.addIssue({
          code: "custom",
          path: ["priority", index, "spellId"],
          message: `spell ${line.spellId} appears twice in priority`,
        });
      }
      seen.add(line.spellId);
    }
  });

export type RotationTemplate = z.infer<typeof RotationTemplateSchema>;
export type RotationTemplateInput = z.input<typeof RotationTemplateSchema>;

/** Parse a template, throwing a Zod error that names the offending line. */
export function parseTemplate(value: unknown): RotationTemplate {
  return RotationTemplateSchema.parse(value);
}
