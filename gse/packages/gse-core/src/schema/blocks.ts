import { z } from "zod";

import { integerKeys } from "./integer-keys";
import {
  type SecureButtonType,
  type StepFunction,
  isKnownBlockType,
  SecureButtonTypeSchema,
  StepFunctionSchema,
} from "./statics";

/**
 * The six GSE3 block types (`docs/GSE_FORMAT.md` §2.3).
 *
 * Every schema here is a Zod *loose* object: unknown keys are kept verbatim so
 * a sequence written by a newer GSE survives a decode/encode round trip
 * (AGENTS.md, "Unknown fields are preserved, not dropped"). That is also why
 * each interface below carries an index signature.
 *
 * `Type` (block kind) and `type` (secure-button kind) are distinct keys and
 * neither is ever case-normalised.
 */

/** Anything a block may carry that we do not model yet. */
interface UnknownKeys {
  [key: string]: unknown;
}

/** `{ Type="Action", type="macro", macro="/cast 34026" }` */
export interface ActionBlock extends UnknownKeys {
  Type: "Action";
  type?: SecureButtonType;
  /** Macro text, or — when it does not start with `/`, `#` or `=` — the name of an in-game macro. */
  macro?: string;
  macrotext?: string;
  spell?: string | number;
  item?: string | number;
  action?: string;
  toy?: string | number;
  unit?: string;
  target?: string | boolean;
  Icon?: string | number;
  IconUserSelected?: boolean;
  Disabled?: boolean;
  /** Present on an Action block, GSE promotes it to a Repeat. */
  Interval?: string | number;
}

/** `{ Type="Repeat", type="macro", macro="…", Interval=3 }` — re-injected into children, not parents. */
export interface RepeatBlock extends UnknownKeys {
  Type: "Repeat";
  type?: SecureButtonType;
  macro?: string;
  macrotext?: string;
  spell?: string | number;
  item?: string | number;
  action?: string;
  toy?: string | number;
  unit?: string;
  target?: string | boolean;
  Icon?: string | number;
  IconUserSelected?: boolean;
  Disabled?: boolean;
  /** Defaults to 2. The legacy `Repeat` key migrates to this one. */
  Interval?: string | number;
}

/**
 * `{ Type="Pause", Clicks=3 }` — expands to N no-op click steps.
 *
 * We emit `Clicks`, never bare `MS`: an upstream bug (`Storage.lua:2505`)
 * makes any non-GCD `MS` behave as 1000 ms, so `MS` is preserved on import
 * but the compiler shows the player the click math instead.
 */
export interface PauseBlock extends UnknownKeys {
  Type: "Pause";
  MS?: number | string;
  Clicks?: number;
}

/** `{ [1]={…}, [2]={…}, Type="Loop", Repeat="3", StepFunction="Sequential" }` */
export interface LoopBlock extends UnknownKeys {
  Type: "Loop";
  /** Integer-keyed children live alongside these string keys. `< 1` is coerced to 1. */
  Repeat?: string | number;
  StepFunction?: StepFunction;
}

/**
 * `{ [1]={ {…} }, [2]={ {…} }, Type="If", Variable="=GSE.V.MyVariable()" }`
 *
 * Evaluated at compile time, out of combat. Both branches are reported by the
 * compiler simulator; GSE cannot branch on combat state.
 */
export interface IfBlock extends UnknownKeys {
  Type: "If";
  Variable?: string;
  StepFunction?: StepFunction;
  /** True branch. */
  1: GseBlock[];
  /** Optional false branch. */
  2?: GseBlock[];
}

/** `{ Type="Embed", Sequence="OtherSequence" }` — registers `Dependencies.Sequences`. */
export interface EmbedBlock extends UnknownKeys {
  Type: "Embed";
  Sequence?: string;
}

/**
 * A block whose `Type` is none of the six documented kinds.
 *
 * GSE adding a block type must not cost a player their sequence: an unknown
 * block decodes verbatim, survives re-encode, and is reported by the
 * validator as `W_UNKNOWN_BLOCK_TYPE` rather than rejected (AGENTS.md,
 * "Unknown fields are preserved, not dropped"; and "our decoder rejects a
 * string the game produced" is a stop-and-ask, not an outcome to design for).
 *
 * TypeScript cannot express "a string that is not one of these six", so
 * narrowing a `GseBlock` by `Type` leaves `UnknownBlock` in the union. Use
 * `isKnownBlockType(block.Type)` when that matters; the *runtime* schema does
 * discriminate, and an unknown `Type` never parses as one of the six.
 */
export interface UnknownBlock extends UnknownKeys {
  Type: string;
}

export type GseBlock =
  ActionBlock | RepeatBlock | PauseBlock | LoopBlock | IfBlock | EmbedBlock | UnknownBlock;

/**
 * Any GSE3 block. Recursive: If branches and Loop children are blocks.
 * The annotation plus `z.lazy` is what breaks the declaration cycle.
 */
export const BlockSchema: z.ZodType<GseBlock> = z.lazy(() => AnyBlockSchema);

const castTargetKeys = {
  spell: z.union([z.string(), z.number()]).optional(),
  item: z.union([z.string(), z.number()]).optional(),
  action: z.string().optional(),
  toy: z.union([z.string(), z.number()]).optional(),
  unit: z.string().optional(),
  target: z.union([z.string(), z.boolean()]).optional(),
  Icon: z.union([z.string(), z.number()]).optional(),
  IconUserSelected: z.boolean().optional(),
  Disabled: z.boolean().optional(),
} as const;

export const ActionBlockSchema = z.looseObject({
  Type: z.literal("Action"),
  type: SecureButtonTypeSchema.optional(),
  macro: z.string().optional(),
  macrotext: z.string().optional(),
  Interval: z.union([z.string(), z.number()]).optional(),
  ...castTargetKeys,
});

export const RepeatBlockSchema = z.looseObject({
  Type: z.literal("Repeat"),
  type: SecureButtonTypeSchema.optional(),
  macro: z.string().optional(),
  macrotext: z.string().optional(),
  Interval: z.union([z.string(), z.number()]).optional(),
  ...castTargetKeys,
});

export const PauseBlockSchema = z.looseObject({
  Type: z.literal("Pause"),
  MS: z.union([z.number(), z.string()]).optional(),
  Clicks: z.number().optional(),
});

export const LoopBlockSchema = z.looseObject({
  Type: z.literal("Loop"),
  Repeat: z.union([z.string(), z.number()]).optional(),
  StepFunction: StepFunctionSchema.optional(),
});

export const IfBlockSchema = z.looseObject({
  Type: z.literal("If"),
  Variable: z.string().optional(),
  StepFunction: StepFunctionSchema.optional(),
  1: z.array(BlockSchema),
  2: z.array(BlockSchema).optional(),
});

export const EmbedBlockSchema = z.looseObject({
  Type: z.literal("Embed"),
  Sequence: z.string().optional(),
});

/** The six documented kinds, discriminated on `Type`. */
export const KnownBlockSchema = z.discriminatedUnion("Type", [
  ActionBlockSchema,
  RepeatBlockSchema,
  PauseBlockSchema,
  LoopBlockSchema,
  IfBlockSchema,
  EmbedBlockSchema,
]);

/**
 * The catch-all. The refinement is what keeps it from swallowing a *malformed*
 * known block: an `If` missing its true branch fails `KnownBlockSchema` and
 * must fail here too, or the error would disappear into a passthrough.
 * `AnyBlockSchema` never routes a known `Type` here, so the refinement guards
 * direct users of this schema.
 */
export const UnknownBlockSchema = z
  .looseObject({ Type: z.string() })
  .refine((block) => !isKnownBlockType(block.Type), {
    message: "block has a known Type and must match that type's schema",
  });

const blockTypeOf = (input: unknown): unknown =>
  input !== null && typeof input === "object" ? (input as { Type?: unknown }).Type : undefined;

/** Re-raise an inner schema's issue on the outer context, its path prefixed by `prefix`. */
function reissue(ctx: z.RefinementCtx, issue: z.core.$ZodIssue, prefix: PropertyKey[]): void {
  ctx.addIssue({ ...issue, path: [...prefix, ...issue.path] });
}

/**
 * A Loop block's integer keys are its children; its string keys are config.
 * The object schema cannot express that, so the children are parsed here and
 * the block is rebuilt from the parsed children — never from the caller's
 * input, so the model shares nothing with it and every child has been through
 * `BlockSchema` (an own `__proto__` dropped, a malformed child refused with
 * its issue at `<key>.<field>`).
 */
function rebuildLoop(
  input: Record<string, unknown>,
  parsed: Record<string, unknown>,
  ctx: z.RefinementCtx,
): GseBlock {
  const children = new Map<string, GseBlock>();
  let failed = false;
  for (const key of integerKeys(input)) {
    const child = BlockSchema.safeParse(input[String(key)]);
    if (child.success) {
      children.set(String(key), child.data);
      continue;
    }
    failed = true;
    for (const issue of child.error.issues) reissue(ctx, issue, [String(key)]);
  }
  if (failed) return z.NEVER;
  return Object.fromEntries(
    Object.entries(parsed).map(([key, value]) =>
      children.has(key) ? [key, children.get(key)] : [key, value],
    ),
  ) as GseBlock;
}

/**
 * Dispatch on `Type`: one of the six documented kinds goes to
 * `KnownBlockSchema`, anything else to `UnknownBlockSchema`. Explicit dispatch
 * rather than `z.union` so a malformed known block reports its own schema's
 * issue at the offending field (`Clicks`, `1.Clicks`, …) and never a
 * union-level complaint about a `Type` that was valid.
 */
const AnyBlockSchema: z.ZodType<GseBlock> = z.unknown().transform((input, ctx): GseBlock => {
  const schema = isKnownBlockType(blockTypeOf(input)) ? KnownBlockSchema : UnknownBlockSchema;
  const result = schema.safeParse(input);
  if (!result.success) {
    for (const issue of result.error.issues) reissue(ctx, issue, []);
    return z.NEVER;
  }
  if (result.data.Type !== "Loop") return result.data;
  return rebuildLoop(input as Record<string, unknown>, result.data, ctx);
});

/** An `Actions` array — a CBOR array, never an integer-keyed map. */
export const ActionsSchema = z.array(BlockSchema);
