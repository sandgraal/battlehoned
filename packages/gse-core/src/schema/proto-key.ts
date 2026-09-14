import { z } from "zod";

/**
 * The one key a GSE model never carries (ADR-0011).
 *
 * An own `__proto__` data property is harmless on the object that holds it
 * and a prototype-pollution payload for whatever copies it by assignment.
 * zod 4 drops it from a loose object's passthrough keys and from a record
 * silently; the helpers here make the drop visible or turn it into a refusal.
 */
export const PROTO_KEY = "__proto__";

/** `true` when `value` is an object with an own `__proto__` property. */
export function hasOwnProtoKey(value: unknown): value is object {
  return (
    value !== null &&
    typeof value === "object" &&
    Object.prototype.hasOwnProperty.call(value, PROTO_KEY)
  );
}

/**
 * Wrap a record schema so an own `__proto__` key is refused with an issue at
 * `<record>.__proto__`, instead of vanishing from the parsed record. Used for
 * `Versions` (whose keys must be canonical integers) and for the name-keyed
 * Collection records (`E_RESERVED_NAME`).
 */
export function refusingOwnProtoKey<T extends z.ZodType>(record: T, message: string) {
  return z.preprocess((input, ctx) => {
    if (hasOwnProtoKey(input)) {
      ctx.addIssue({ code: "custom", path: [PROTO_KEY], message, input });
    }
    return input;
  }, record);
}
