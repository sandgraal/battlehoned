import { PROTO_KEY } from "./proto-key";

/**
 * Copying and merging model objects without touching a prototype
 * (ADR-0011, third amendment).
 *
 * A parsed model is ordinary data, but it may legitimately keep a member named
 * `constructor` (GSE lets a player use that name) whose value carries a
 * `prototype` key. A hand-written recursive copy that assigns keys by bracket
 * (`target[key] = …`) walks into `target.constructor.prototype` — which is
 * `Object.prototype` on a fresh `{}` — and pollutes every object in the
 * process. `Object.assign`, `for…in` copies and spread-into-JSX have related
 * failure modes for an own `__proto__` key.
 *
 * `cloneModel` and `mergeModel` are the sanctioned way to copy or update a
 * model. They build every object with `Object.fromEntries`, which defines own
 * properties and never assigns through a setter or into a prototype chain;
 * they drop an own `__proto__` key; and the copy is made of ordinary objects
 * (prototype `Object.prototype`) that share nothing with their inputs.
 * M1-09's lint bans the unsafe patterns and names these two as the fix.
 */

/** A path into a model: object keys verbatim, array indices as numbers. */
export type ModelPath = readonly (string | number)[];

/** Dotted spelling of a {@link ModelPath}, e.g. `"Versions.1.KeyPress.0.__proto__"`. */
export function dottedPath(path: ModelPath): string {
  return path.map(String).join(".");
}

/** What the copier tells its caller about while it walks. */
export interface CopyVisitor {
  /** An own `__proto__` key was met at `path` and is being dropped. */
  onProtoKey?: (path: ModelPath) => void;
}

/**
 * Plain data objects: object literals, JSON output, decoder output. Class
 * instances, `Map`s and typed arrays are not model data and pass through by
 * reference — the codec hands the schema plain data, never those.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Deep-copy `value` into ordinary objects and arrays, dropping every own
 * `__proto__` key and reporting each drop to `visit`. Primitives and non-plain
 * objects are returned as they are.
 */
export function copyModelValue(value: unknown, path: ModelPath = [], visit?: CopyVisitor): unknown {
  if (Array.isArray(value)) {
    return value.map((item: unknown, index) => copyModelValue(item, [...path, index], visit));
  }
  if (!isPlainObject(value)) return value;
  const entries: [string, unknown][] = [];
  for (const key of Object.keys(value)) {
    if (key === PROTO_KEY) {
      visit?.onProtoKey?.([...path, key]);
      continue;
    }
    entries.push([key, copyModelValue(value[key], [...path, key], visit)]);
  }
  return Object.fromEntries(entries);
}

/**
 * A deep copy of a model made of ordinary objects, sharing nothing with the
 * input. An own `__proto__` key anywhere in the input is dropped; a member
 * named `constructor` or `prototype` is copied as ordinary data.
 */
export function cloneModel<T>(model: T): T {
  return copyModelValue(model) as T;
}

/**
 * A patch for `mergeModel`: every object level is partial; arrays and
 * primitives are replaced whole.
 */
export type ModelPatch<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: ModelPatch<T[K]> }
    : T;

function mergeValues(base: unknown, patch: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(patch)) return copyModelValue(patch);
  const merged = new Map<string, unknown>();
  for (const key of Object.keys(base)) {
    if (key !== PROTO_KEY) merged.set(key, copyModelValue(base[key]));
  }
  for (const key of Object.keys(patch)) {
    if (key === PROTO_KEY) continue;
    const value = patch[key];
    if (value === undefined) continue;
    merged.set(
      key,
      Object.prototype.hasOwnProperty.call(base, key)
        ? mergeValues(base[key], value)
        : copyModelValue(value),
    );
  }
  return Object.fromEntries(merged);
}

/**
 * A new model equal to `base` with `patch` applied: plain objects merge key by
 * key, recursively; an array, primitive or `null` in the patch replaces the
 * base value whole; an `undefined` patch value leaves the base value alone (as
 * JSON would, it is "no value", not "delete"). Neither input is mutated, the
 * result shares nothing with either, own `__proto__` keys on both sides are
 * dropped, and a `constructor` member merges as ordinary data.
 */
export function mergeModel<T extends object>(base: T, patch: ModelPatch<T>): T {
  return mergeValues(base, patch) as T;
}
