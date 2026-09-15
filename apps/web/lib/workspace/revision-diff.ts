/**
 * Structural diff between two decoded GSE revisions (M2-05).
 *
 * Revisions store the *decoded* `@gse/core` model as their `body` (M2-01), so a
 * meaningful diff compares those models block by block — never a text diff of
 * the re-encoded `!GSE3!` string, which would be noise the moment key order or
 * compression changed. Everything load-bearing is borrowed from `@gse/core`:
 *
 * - **Equality is `contentHash`.** Two subtrees are "the same" when their
 *   canonical-CBOR SHA-256 matches, exactly the identity a Revision is
 *   addressed by. Key order never moves the digest, so a re-ordered-but-equal
 *   object is correctly reported as unchanged.
 * - **The model is not reimplemented here.** We walk the plain decoded data and
 *   label nodes using the schema's own field lists and `dottedPath`.
 *
 * Two invariants shape the walk:
 *
 * - **Unknown fields are honest, not dropped.** The walk visits the union of
 *   both sides' keys, so a field `@gse/core` does not model still appears in the
 *   diff (flagged `unknownField`) instead of vanishing.
 * - **Integer keys stay integers.** `Versions`, Loop and If children arrive as
 *   canonical decimal string keys and `Actions` as arrays; the walk reads them
 *   as-is and never re-spells a key, so the model's integer-key shape is
 *   untouched.
 */
import {
  ActionBlockSchema,
  CollectionSchema,
  contentHash,
  dottedPath,
  EmbedBlockSchema,
  IfBlockSchema,
  LoopBlockSchema,
  MacroSchema,
  MetaDataSchema,
  PauseBlockSchema,
  RepeatBlockSchema,
  SequenceSchema,
  VariableSchema,
  VersionSchema,
  type GseObject,
} from "@gse/core";

/** How a node changed between the two revisions. */
export type ChangeKind = "added" | "removed" | "changed";

/**
 * The structural role of the changed node, derived from where it sits in the
 * model — so the UI can group "a block was added" apart from "a field changed".
 */
export type ChangeRole = "version" | "block" | "member" | "field";

export interface StructuralChange {
  kind: ChangeKind;
  role: ChangeRole;
  /** Model path, integer-map keys as their canonical strings, array indices as numbers. */
  path: (string | number)[];
  /** Dotted spelling of {@link path}, via `@gse/core`'s `dottedPath`. */
  dottedPath: string;
  /** The value on the older revision, absent for an `added` node. */
  before?: unknown;
  /** The value on the newer revision, absent for a `removed` node. */
  after?: unknown;
  /**
   * The field key is not one `@gse/core` models — a preserved unknown field
   * riding along from a newer GSE. Only ever set on `field`-role changes.
   */
  unknownField: boolean;
}

export interface StructuralDiff {
  /** True when both revisions hash identically — no structural change at all. */
  identical: boolean;
  changes: StructuralChange[];
}

/**
 * The union of every field name modelled across all `@gse/core` object schemas.
 * A leaf key absent from this set is an unknown field the decoder preserved.
 * Read from each schema's own `.shape` so it tracks the schema, never a
 * hand-maintained copy that could drift.
 */
const MODELLED_KEYS: ReadonlySet<string> = new Set(
  [
    SequenceSchema,
    MetaDataSchema,
    VersionSchema,
    VariableSchema,
    MacroSchema,
    CollectionSchema,
    ActionBlockSchema,
    RepeatBlockSchema,
    PauseBlockSchema,
    LoopBlockSchema,
    IfBlockSchema,
    EmbedBlockSchema,
  ].flatMap((schema) => Object.keys((schema as { shape?: Record<string, unknown> }).shape ?? {})),
);

/** Canonical-CBOR identity of any model value, delegated to `@gse/core`. */
function hashOf(value: unknown): string {
  return contentHash(value as GseObject);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Canonical non-negative integer spelling — a `Versions`/Loop/If child key. */
function isIntegerKey(segment: string | number): boolean {
  return typeof segment === "string" && /^(?:0|[1-9][0-9]*)$/.test(segment);
}

/**
 * Classify a change by scanning its path for the nearest structural marker:
 * a `Versions` map entry is a version tab, an `Actions` array element is a
 * block, a `Sequences`/`Variables`/`Macros` map entry is a collection member.
 * Anything else is a field.
 */
function roleFor(path: (string | number)[]): ChangeRole {
  for (let i = 0; i < path.length; i += 1) {
    const segment = path[i];
    const tail = path.length - i;
    if (segment === "Versions" && tail === 2) return "version";
    if (segment === "Actions" && tail === 2 && typeof path[i + 1] === "number") return "block";
    if (
      (segment === "Sequences" || segment === "Variables" || segment === "Macros") &&
      tail === 2
    ) {
      return "member";
    }
  }
  return "field";
}

function isUnknownField(role: ChangeRole, path: (string | number)[]): boolean {
  if (role !== "field") return false;
  const leaf = path[path.length - 1];
  if (leaf === undefined || typeof leaf === "number") return false;
  if (isIntegerKey(leaf)) return false;
  return !MODELLED_KEYS.has(leaf);
}

function record(
  changes: StructuralChange[],
  kind: ChangeKind,
  path: (string | number)[],
  before: unknown,
  after: unknown,
): void {
  const role = roleFor(path);
  const change: StructuralChange = {
    kind,
    role,
    path,
    dottedPath: dottedPath(path),
    unknownField: isUnknownField(role, path),
  };
  if (kind !== "added") change.before = before;
  if (kind !== "removed") change.after = after;
  changes.push(change);
}

function walk(
  before: unknown,
  after: unknown,
  path: (string | number)[],
  changes: StructuralChange[],
): void {
  const beforePresent = before !== undefined;
  const afterPresent = after !== undefined;
  if (!beforePresent && !afterPresent) return;
  if (beforePresent && afterPresent && hashOf(before) === hashOf(after)) return;
  if (!beforePresent) {
    record(changes, "added", path, undefined, after);
    return;
  }
  if (!afterPresent) {
    record(changes, "removed", path, before, undefined);
    return;
  }

  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    for (const key of keys) walk(before[key], after[key], [...path, key], changes);
    return;
  }

  if (Array.isArray(before) && Array.isArray(after)) {
    const length = Math.max(before.length, after.length);
    for (let i = 0; i < length; i += 1) walk(before[i], after[i], [...path, i], changes);
    return;
  }

  // Differing types, or two differing primitives.
  record(changes, "changed", path, before, after);
}

/**
 * The block-level structural diff of two decoded GSE bodies, oldest as
 * `before`. Identical subtrees (by `contentHash`) are omitted; each remaining
 * change carries its model path, role and whether its field is one we model.
 */
export function diffModels(before: GseObject, after: GseObject): StructuralDiff {
  if (hashOf(before) === hashOf(after)) return { identical: true, changes: [] };
  const changes: StructuralChange[] = [];
  walk(before, after, [], changes);
  return { identical: changes.length === 0, changes };
}
