// A stand-in until M27-10: `scripts/gen_sync_schema.py` will write this file
// from the `syncplan` models, with these two exports. `lib/plans.ts` reads
// them, so a new kind needs no change there.

/** The plan kinds added after the first three. */
export const GENERATED_PLAN_KINDS: readonly string[] = [];

/** Each such kind's body, by kind. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- empty until the generator writes it
export interface GeneratedPlanBodies {}
