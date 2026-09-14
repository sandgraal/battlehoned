/**
 * ADR-0011 model-safety lint fixture (M1-09).
 *
 * Every FORBIDDEN block below is one of the prototype-pollution copy patterns
 * the M1-01T security review showed replaces a prototype or pollutes
 * `Object.prototype` when applied to a GSE model object; each must raise
 * exactly one `no-restricted-syntax`/`no-restricted-imports` error. Every
 * ALLOWED block is a safe copy shape the ADR permits and must raise none.
 *
 * The fixture is intentionally self-contained: it does NOT import
 * cloneModel/mergeModel (those land under M1-01); the rule *messages* name
 * them. `Model` is a stand-in for a decoded GSE model that may carry an own
 * `constructor`/`__proto__` key.
 */

// FORBIDDEN 3a: deep-merge library (lodash.merge).
import lodashMerge from "lodash.merge";
// FORBIDDEN 3b: deep-merge library (deepmerge).
import deepmerge from "deepmerge";
// FORBIDDEN 3c: deep-merge library (merge-deep).
import mergeDeep from "merge-deep";

type Model = Record<string, unknown>;

declare const model: Model;
declare const other: Model;
declare function Panel(props: Record<string, unknown>): unknown;

// FORBIDDEN 1: Object.assign into a fresh {} target.
export const assigned = Object.assign({}, model);

// FORBIDDEN 2: for…in key copy into a fresh object.
export function forInCopy(source: Model): Model {
  const out: Model = {};
  for (const key in source) {
    out[key] = source[key];
  }
  return out;
}

// FORBIDDEN 4: JSX spread of a whole model object.
export const panel = <Panel {...model} />;

// FORBIDDEN 5: hand-written recursive merge with bracket assignment over the
// source's own entries.
export function mergeInto(target: Model, source: Model): Model {
  for (const [key, value] of Object.entries(source)) {
    if (value && typeof value === "object") {
      mergeInto(target[key] as Model, value as Model);
    } else {
      target[key] = value;
    }
  }
  return target;
}

// Reference the merge-lib imports so they read as used, without invoking them
// (the point is the import statement, not a call).
export const libs = [lodashMerge, deepmerge, mergeDeep];

// ---------------------------------------------------------------------------
// ALLOWED — each must raise zero errors.

// ALLOWED a: object spread.
export const spread = { ...model };

// ALLOWED b: Object.fromEntries.
export const fromEntries = Object.fromEntries(Object.entries(model));

// ALLOWED c: structuredClone.
export const cloned = structuredClone(model);

// ALLOWED d: Object.defineProperty.
export const defined = Object.defineProperty({}, "field", { value: other });

// ALLOWED e: object spread merge (not a bracket-assignment recursion).
export const spreadMerge = { ...model, ...other };
