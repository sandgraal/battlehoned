import { z } from "zod";

import { MacroSchema } from "./macro";
import { SequenceSchema } from "./sequence";
import { VariableSchema } from "./variable";

/**
 * Collection payload — `docs/GSE_FORMAT.md` §3.
 *
 * Members are keyed by name and hold the raw object tables. Protected members
 * arrive as `!GSE3!+` strings; we refuse to carry those, so the decoder
 * (M1-03) raises `ProtectedContentError` rather than modelling them here.
 */
export const CollectionSchema = z.looseObject({
  Sequences: z.record(z.string(), SequenceSchema).optional(),
  Variables: z.record(z.string(), VariableSchema).optional(),
  Macros: z.record(z.string(), MacroSchema).optional(),
  ElementCount: z.number().optional(),
});
export type Collection = z.infer<typeof CollectionSchema>;
