import type { ZodType } from "zod";

import { NotImplementedError } from "../errors";

/**
 * Parse with reported findings — the seam for ADR-0011 (Proposed, amended
 * twice on 2026-09-13).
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
 * Seams stubbed by M1-01T; implemented by M1-01.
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

/**
 * Parse `input` with `schema`, returning the model and every finding raised.
 *
 * @throws ReservedNameError for a Collection member named `__proto__`.
 * @throws NotImplementedError until M1-01.
 */
export function parseWithFindings<T>(_schema: ZodType<T>, _input: unknown): ParsedWithFindings<T> {
  throw new NotImplementedError("M1-01", "parseWithFindings()");
}
