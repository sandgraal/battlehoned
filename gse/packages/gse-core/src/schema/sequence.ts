import { z } from "zod";

import { ActionsSchema } from "./blocks";
import { integerKeyedRecord } from "./integer-keys";
import { refusingOwnProtoKey } from "./proto-key";
import { CONTEXT_KEYS, StepFunctionSchema } from "./statics";

/**
 * Sequence, MetaData and Version — `docs/GSE_FORMAT.md` §2.
 * Every object is loose: unknown keys ride along and are re-emitted.
 */

/**
 * A `Versions` key: a non-negative integer (`Storage.lua:1218
 * contextVersionPriority` reads these straight into `Versions[n]`). Never
 * fractional, never negative; any value is accepted, sparse maps are legal.
 */
const VersionNumberSchema = z.number().int().nonnegative();

const contextVersionKeys = Object.fromEntries(
  CONTEXT_KEYS.map((key) => [key, VersionNumberSchema.optional()]),
) as Record<(typeof CONTEXT_KEYS)[number], z.ZodOptional<typeof VersionNumberSchema>>;

/**
 * `MetaData` (§2.1).
 *
 * `Checksum` is modelled so an imported sequence keeps it verbatim; the
 * encoder never writes one (it cannot be computed off-client and a wrong one
 * shows a tamper warning). `noExport` marks protected content, which never
 * leaves this tool.
 */
export const MetaDataSchema = z.looseObject({
  Name: z.string().optional(),
  Author: z.string().optional(),
  /** A spec id, a class id 1–13, or 0 for Global. See `@gse/wow-data`. */
  SpecID: z.number().optional(),
  /** The version used when no context matches. */
  Default: VersionNumberSchema.optional(),
  GSEVersion: z.number().optional(),
  Help: z.string().optional(),
  /** Markdown, written by gse.tools only. When present, `Help` is read-only in game. */
  Notes: z.string().optional(),
  Helplink: z.string().optional(),
  Disabled: z.boolean().optional(),
  DisableEditor: z.boolean().optional(),
  /** §1.7 — preserved on import, never emitted. */
  Checksum: z.string().optional(),
  Dependencies: z
    .looseObject({
      Variables: z.array(z.string()).optional(),
      Sequences: z.array(z.string()).optional(),
      Macros: z.array(z.string()).optional(),
    })
    .optional(),
  /** `%Y%m%d%H%M%S`, UTC. */
  LastUpdated: z.string().optional(),
  /** `name.."|"..author` — minted once, never recomputed. */
  OriginKey: z.string().optional(),
  /** gse.tools id; cleared on duplication. */
  PlatformID: z.string().optional(),
  /** Protected content. Never re-exported, never added to the fixture corpus. */
  noExport: z.boolean().optional(),
  TOC: z.unknown().optional(),
  EnforceCompatability: z.unknown().optional(),
  ManualIntervention: z.unknown().optional(),
  /**
   * Legacy, no longer written by GSE since 2026-03-13. Display only.
   *
   * `docs/GSE_FORMAT.md` §2.1 types it "string/table". A Lua table reaches
   * the wire as a CBOR map (string keys) or, when gapless or empty, as a
   * CBOR array (§8) — a live 3.3.x client writes an empty talent table as an
   * empty array (M1-11). `Talents` is not one of the §8 integer-keyed
   * positions, so the codec never normalises between the two shapes: an
   * array is preserved as an array and re-emitted as one.
   */
  Talents: z
    .union([z.string(), z.record(z.string(), z.unknown()), z.array(z.unknown())])
    .optional(),
  ...contextVersionKeys,
});
export type MetaData = z.infer<typeof MetaDataSchema>;

/**
 * A Version (§2.2) — one macro variant inside a Sequence, not a release.
 *
 * `KeyPress` and `KeyRelease` are inert GSE2 carry-over. They are modelled so
 * a round trip is lossless and are never compiled (AGENTS.md, anti-patterns).
 * There is no `LoopLimit` field; it is a computed local in `processAction`.
 */
export const VersionSchema = z.looseObject({
  Actions: ActionsSchema.optional(),
  InbuiltVariables: z
    .looseObject({
      /** true: reset to step 1 on leaving combat. nil: follow the global setting. */
      Combat: z.boolean().optional(),
    })
    .optional(),
  Label: z.string().optional(),
  StepFunction: StepFunctionSchema.optional(),
  /** Inert in GSE3. Preserved, never compiled. */
  KeyPress: z.unknown().optional(),
  /** Inert in GSE3. Preserved, never compiled. */
  KeyRelease: z.unknown().optional(),
});
export type Version = z.infer<typeof VersionSchema>;

/**
 * A Sequence (§2).
 *
 * `Versions` is a CBOR map with unsigned-integer keys and may be sparse. It is
 * modelled as a record keyed by the canonical decimal spelling of the integer;
 * see `src/schema/integer-keys.ts` and the package README for why, and for the
 * helper that converts back at the codec boundary. A key that is not a
 * canonical integer — `"1.5"`, `"constructor"`, `"__proto__"` — is refused
 * with an issue at `Versions.<key>` (ADR-0011).
 */
export const SequenceSchema = z.looseObject({
  MetaData: MetaDataSchema,
  Versions: refusingOwnProtoKey(
    integerKeyedRecord(VersionSchema),
    "GSE integer-map keys must be canonical non-negative integers",
  ),
  /** Defaulted to `{}` by GSE and never populated by the addon. */
  WeakAuras: z.unknown().optional(),
  /** Observed in delta fixtures; preserved verbatim. */
  LastUpdated: z.unknown().optional(),
  Default: z.unknown().optional(),
  VersionLabels: z.unknown().optional(),
  GSEDeltaFork: z.unknown().optional(),
  PlatformID: z.unknown().optional(),
});
export type Sequence = z.infer<typeof SequenceSchema>;
