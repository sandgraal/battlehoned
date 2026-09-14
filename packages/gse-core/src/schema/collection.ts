import { z } from "zod";

import { MacroSchema } from "./macro";
import { refusingOwnProtoKey } from "./proto-key";
import { SequenceSchema } from "./sequence";
import { VariableSchema } from "./variable";

/**
 * Collection payload — `docs/GSE_FORMAT.md` §3.
 *
 * Members are keyed by name and hold the raw object tables. Protected members
 * arrive as `!GSE3!+` strings; we refuse to carry those, so the decoder
 * (M1-03) raises `ProtectedContentError` rather than modelling them here.
 *
 * `__proto__` is the only reserved member name (ADR-0011 as amended): the
 * schema refuses it with an issue at `<record>.__proto__`, and
 * `parseWithFindings` raises `ReservedNameError` (`E_RESERVED_NAME`). Members
 * named `constructor` or `prototype` are names GSE lets a player use and are
 * carried as own data properties.
 */
const RESERVED_MEMBER_NAME = "E_RESERVED_NAME: a Collection member cannot be named __proto__";

const membersOf = <T extends z.ZodType>(member: T) =>
  refusingOwnProtoKey(z.record(z.string(), member), RESERVED_MEMBER_NAME);

export const CollectionSchema = z.looseObject({
  Sequences: membersOf(SequenceSchema).optional(),
  Variables: membersOf(VariableSchema).optional(),
  Macros: membersOf(MacroSchema).optional(),
  ElementCount: z.number().optional(),
});
export type Collection = z.infer<typeof CollectionSchema>;
