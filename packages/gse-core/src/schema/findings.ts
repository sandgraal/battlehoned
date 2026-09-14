import type { ZodType } from "zod";

import { CollectionSchema } from "./collection";
import { copyModelValue, dottedPath, type ModelPath } from "./model";
import { PROTO_KEY } from "./proto-key";

/**
 * Parse with reported findings — the seam for ADR-0011 (Proposed, amended
 * three times).
 *
 * - An own `__proto__` key is dropped from the parsed model and reported as
 *   `W_PROTO_KEY_DROPPED`, never silently, at **every depth** of the imported
 *   value: structural levels (Sequence, MetaData, Version, every block kind,
 *   Loop/If children, Variable, Macro, Collection payload), unknown/catch-all
 *   keys, `z.unknown()` fields (`MetaData.TOC`, `Version.KeyPress`,
 *   `Sequence.WeakAuras`, …), arrays inside them, and record keys such as
 *   `MetaData.Talents`.
 * - `__proto__` is the **only** reserved Collection member name: a
 *   `Sequences`, `Variables` or `Macros` member named `__proto__` is refused
 *   with {@link ReservedNameError} (`E_RESERVED_NAME`). Members named
 *   `constructor` or `prototype` are names GSE allows and are kept as own data
 *   properties.
 * - The parsed model is made of ordinary objects (prototype `Object.prototype`)
 *   and never shares objects with the caller's input.
 *
 * How: the input is deep-copied by `copyModelValue` first, which builds
 * ordinary objects, drops each own `__proto__` and reports its path; the
 * schema then parses the copy. The drop happens before zod sees the value, so
 * it is the same at a modelled level, inside a `z.unknown()` field and inside
 * an unknown key.
 */

/** A finding raised while parsing, e.g. `W_PROTO_KEY_DROPPED`. */
export interface SchemaFinding {
  ruleId: string;
  severity: "error" | "warning";
  /**
   * Dotted path to the offending key, array indices as numbers, e.g.
   * `"MetaData.__proto__"`, `"Versions.1.KeyPress.0.__proto__"`.
   */
  path: string;
  message: string;
}

export interface ParsedWithFindings<T> {
  value: T;
  findings: SchemaFinding[];
}

/**
 * A Collection member is named `__proto__`, the only reserved member name
 * (ADR-0011 as amended). Members named `constructor` or `prototype` are kept.
 */
export class ReservedNameError extends Error {
  readonly ruleId = "E_RESERVED_NAME";
  /** Dotted path naming the member, e.g. `"Sequences.__proto__"`. */
  readonly path: string;

  constructor(path: string, message?: string) {
    super(message ?? `E_RESERVED_NAME: ${path}`);
    this.name = "ReservedNameError";
    this.path = path;
  }
}

/** The name-keyed records of a Collection payload (`docs/GSE_FORMAT.md` §3). */
const COLLECTION_MEMBER_RECORDS: readonly string[] = ["Sequences", "Variables", "Macros"];

/** `Sequences.__proto__`, `Variables.__proto__`, `Macros.__proto__` — a member name, not a structural key. */
function isReservedMemberPath(schema: ZodType, path: ModelPath): boolean {
  return (
    schema === (CollectionSchema as ZodType) &&
    path.length === 2 &&
    COLLECTION_MEMBER_RECORDS.includes(String(path[0]))
  );
}

/**
 * Parse `input` with `schema`, returning the model and every finding raised.
 *
 * @throws ReservedNameError for a Collection member named `__proto__`.
 * @throws ZodError when the sanitised input does not match `schema`.
 */
export function parseWithFindings<T>(schema: ZodType<T>, input: unknown): ParsedWithFindings<T> {
  const findings: SchemaFinding[] = [];
  const sanitised = copyModelValue(input, [], {
    onProtoKey: (path) => {
      const dotted = dottedPath(path);
      if (isReservedMemberPath(schema, path)) {
        throw new ReservedNameError(
          dotted,
          `E_RESERVED_NAME: a Collection member cannot be named "${PROTO_KEY}" (${dotted})`,
        );
      }
      findings.push({
        ruleId: "W_PROTO_KEY_DROPPED",
        severity: "warning",
        path: dotted,
        message: `Dropped the own "${PROTO_KEY}" key at ${dotted}: a GSE model never carries one (ADR-0011)`,
      });
    },
  });
  return { value: schema.parse(sanitised), findings };
}
