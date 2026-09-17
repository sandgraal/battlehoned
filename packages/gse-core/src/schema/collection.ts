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

/**
 * A live GSE 3.3.33 client serialises an *empty* member group (`Variables`,
 * `Macros`, `Sequences` with no members) as an empty Lua table `{}`, which
 * reaches the wire as a CBOR **empty array** (major 4, zero items) — the same
 * `{}`-ambiguity as the M1-11 `MetaData.Talents` case (§8). Unlike `Talents`
 * (a display-only field with no member shape, preserved as-is), a member group
 * is a name-keyed record everywhere downstream, so the decoder normalises the
 * empty-array shape to an empty record `{}`. Both an empty CBOR map and an
 * empty CBOR array deserialise to `{}` in GSE, so this is lossless; the encoder
 * keeps its canonical empty-map shape and we do not re-emit the array (M1-12).
 * A *non-empty* array at a group position is a genuine shape error and is left
 * to the record schema to reject.
 */
const normalisingEmptyGroupArray = <T extends z.ZodType>(record: T) =>
  z.preprocess((input) => (Array.isArray(input) && input.length === 0 ? {} : input), record);

const membersOf = <T extends z.ZodType>(member: T) =>
  normalisingEmptyGroupArray(
    refusingOwnProtoKey(z.record(z.string(), member), RESERVED_MEMBER_NAME),
  );

export const CollectionSchema = z.looseObject({
  Sequences: membersOf(SequenceSchema).optional(),
  Variables: membersOf(VariableSchema).optional(),
  Macros: membersOf(MacroSchema).optional(),
  ElementCount: z.number().optional(),
});
export type Collection = z.infer<typeof CollectionSchema>;
