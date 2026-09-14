import { z } from "zod";

/**
 * The closed vocabularies of GSE3, mirroring `GSE/API/Statics.lua`.
 * Cited in `docs/GSE_FORMAT.md` §2.3.
 */

/**
 * Block kind. Note the capital `T`: `Type` (block kind) and `type`
 * (secure-button kind) are different, case-significant keys and the schema
 * never normalises either (AGENTS.md, "Domain warning").
 */
export const BLOCK_TYPES = ["Action", "Repeat", "Pause", "Loop", "If", "Embed"] as const;

/** The six documented kinds, for the validator and for editor pickers. */
export const BlockTypeSchema = z.enum(BLOCK_TYPES);
export type BlockType = z.infer<typeof BlockTypeSchema>;

/**
 * A block whose `Type` is none of the six still parses and round-trips (see
 * `UnknownBlock` in `blocks.ts`); the validator flags it as
 * `W_UNKNOWN_BLOCK_TYPE`. A GSE release that adds a block type must not cost
 * a player their sequence.
 */
export function isKnownBlockType(value: unknown): value is BlockType {
  return typeof value === "string" && (BLOCK_TYPES as readonly string[]).includes(value);
}

/**
 * Secure-button kind — the lowercase `type` key on Action and Repeat blocks.
 *
 * `"click"` is deliberately **not** here: `docs/GSE_FORMAT.md` §2.4 defines
 * `{type="click"}` as the no-op step the compiler emits when it expands a
 * Pause, not a value an author sets on an Action (§2.3 lists the five above).
 * An import carrying it still round-trips — see `KnownSecureButtonTypeSchema`
 * versus `SecureButtonTypeSchema` below.
 */
export const SECURE_BUTTON_TYPES = ["macro", "spell", "item", "pet", "toy"] as const;

/** The closed list, for the validator and for editor pickers. */
export const KnownSecureButtonTypeSchema = z.enum(SECURE_BUTTON_TYPES);
export type KnownSecureButtonType = z.infer<typeof KnownSecureButtonTypeSchema>;

/**
 * What the *schema* accepts. Any string: a GSE release that adds a secure
 * button kind must survive decode → encode verbatim rather than be rejected
 * (AGENTS.md, "Unknown fields are preserved, not dropped"; and a decoder that
 * refuses a string the game produced is a stop-and-ask, not a feature).
 * The validator flags the unknown value as `W_UNKNOWN_SECURE_TYPE`.
 */
export const SecureButtonTypeSchema = z.string();
export type SecureButtonType = KnownSecureButtonType | (string & {});

export function isKnownSecureButtonType(value: unknown): value is KnownSecureButtonType {
  return typeof value === "string" && (SECURE_BUTTON_TYPES as readonly string[]).includes(value);
}

/**
 * Step functions. "Priority" is statistical weighting compiled out of combat,
 * not decision logic: GSE cannot read combat state (AGENTS.md).
 */
export const STEP_FUNCTIONS = ["Sequential", "Priority", "ReversePriority", "Random"] as const;

/** The closed list, for the validator and for editor pickers. */
export const KnownStepFunctionSchema = z.enum(STEP_FUNCTIONS);
export type KnownStepFunction = z.infer<typeof KnownStepFunctionSchema>;

/** Any string, for the same round-trip reason. Validator: `W_UNKNOWN_STEP_FUNCTION`. */
export const StepFunctionSchema = z.string();
export type StepFunction = KnownStepFunction | (string & {});

export function isKnownStepFunction(value: unknown): value is KnownStepFunction {
  return typeof value === "string" && (STEP_FUNCTIONS as readonly string[]).includes(value);
}

/**
 * `MetaData` context keys, each holding a version number. Resolution order is
 * first-match-wins down this list, then `Default`
 * (`Storage.lua:1218 contextVersionPriority`).
 */
export const CONTEXT_KEYS = [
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
] as const;
export type ContextKey = (typeof CONTEXT_KEYS)[number];

/** The `!GSE3!` wire prefix. `!GSE3!+` is the protected envelope we never produce. */
export const GSE3_PREFIX = "!GSE3!";
export const GSE3_PROTECTED_PREFIX = "!GSE3!+";

/** Hard limits from the game client, enforced by the validator (M1-06). */
export const LIMITS = {
  /** WoW macrotext characters per block. */
  blockCharacters: 255,
  /** Compiled steps before Lua reports "function or expression too complex". */
  compiledSteps: 255,
  /** `GSEOptions.msClickRate` default, in milliseconds. */
  defaultClickRateMs: 250,
} as const;
