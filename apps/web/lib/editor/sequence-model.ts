/**
 * Pure, immutable helpers for the block editor (M2-03).
 *
 * The editor works on a `@gse/core` `Sequence` model directly — the same shape
 * a revision stores and the codec round-trips — and never reshapes it: unknown
 * keys ride along untouched so a sequence written by a newer GSE survives an
 * edit (AGENTS.md, "Unknown fields are preserved, not dropped").
 *
 * Two integer-key invariants are load-bearing here and are the reason this file
 * exists rather than editing plain objects inline:
 *
 * - **`Versions` is a sparse integer-keyed map.** Keys are the canonical decimal
 *   spelling of a non-negative integer (`"1"`, `"3"`); the codec turns them into
 *   CBOR unsigned-integer keys. A version tab is addressed by its integer key,
 *   never by tab position, so switching or adding a version never renumbers the
 *   others and the sparse map is preserved (AGENTS.md, "Integer keys stay
 *   integers").
 * - **Loop children and If branches are integer-keyed too.** A Loop block mixes
 *   integer-keyed children with string config; an If block holds its true branch
 *   at `[1]` and its optional false branch at `[2]`. These helpers read and
 *   rewrite those children as ordered arrays without ever turning a key into a
 *   string the codec would reject.
 *
 * `Type` (block kind) and `type` (secure-button kind) are distinct, never
 * conflated. `KeyPress` / `KeyRelease` are inert GSE2 carry-over: this editor
 * never creates them and never gives them semantics; an imported sequence keeps
 * them verbatim through the untouched-unknown-keys path.
 */
import { EMITTED_GSE_VERSION } from "@gse/core";
import type { GseBlock, Sequence, Version } from "@gse/core";
import { BLOCK_TYPES, type BlockType, CONTEXT_KEYS, type ContextKey } from "@gse/core/schema";

/** Canonical non-negative integer spelling — no leading zeros, no sign, no `1.0`. */
const CANONICAL_INT = /^(0|[1-9][0-9]*)$/;

export function isCanonicalIntegerKey(key: string): boolean {
  return CANONICAL_INT.test(key);
}

/** The integer keys of an integer-keyed object, ascending. Non-integer keys are ignored. */
function integerKeysAscending(record: Record<string, unknown>): number[] {
  return Object.keys(record)
    .filter(isCanonicalIntegerKey)
    .map(Number)
    .sort((a, b) => a - b);
}

/** A fresh, empty sequence body for a brand-new creation: one Default version, no blocks. */
export function newSequenceBody(name: string): Sequence {
  return {
    MetaData: { Name: name, GSEVersion: EMITTED_GSE_VERSION },
    Versions: { 1: { Label: "Default", Actions: [] } },
  };
}

/** The version keys of a sequence, ascending. */
export function listVersionKeys(seq: Sequence): number[] {
  return integerKeysAscending(seq.Versions as Record<string, unknown>);
}

/** The version at an integer key, or `undefined`. */
export function getVersion(seq: Sequence, key: number): Version | undefined {
  return (seq.Versions as Record<string, Version | undefined>)[String(key)];
}

/** The active version's block list, or `[]` when the version has no `Actions`. */
export function getVersionActions(seq: Sequence, key: number): GseBlock[] {
  const version = getVersion(seq, key);
  return version?.Actions ? [...version.Actions] : [];
}

/** Replace a version wholesale, preserving the sparse map and every other version. */
export function setVersion(seq: Sequence, key: number, version: Version): Sequence {
  return { ...seq, Versions: { ...seq.Versions, [String(key)]: version } };
}

/** Replace a version's `Actions` array; every other field and key is preserved. */
export function setVersionActions(seq: Sequence, key: number, actions: GseBlock[]): Sequence {
  const version = getVersion(seq, key) ?? {};
  return setVersion(seq, key, { ...version, Actions: actions });
}

/** Patch version-level fields (`Label`, `StepFunction`, …), preserving unknown keys. */
export function patchVersion(seq: Sequence, key: number, patch: Partial<Version>): Sequence {
  const version = getVersion(seq, key) ?? {};
  return setVersion(seq, key, { ...version, ...patch });
}

/**
 * Add a new empty version at the next unused integer key (max + 1, or 1 for the
 * first). Returns the new sequence and the key so the caller can select the tab.
 */
export function addVersion(seq: Sequence): { seq: Sequence; key: number } {
  const keys = listVersionKeys(seq);
  const key = keys.length === 0 ? 1 : Math.max(...keys) + 1;
  const version: Version = { Label: `Version ${key}`, Actions: [] };
  return { seq: setVersion(seq, key, version), key };
}

/**
 * Remove a version by its integer key. The last remaining version is never
 * removed — a sequence must keep at least one — so removing it is a no-op.
 * Other keys keep their integer values; the map simply becomes sparser.
 *
 * Any context route (§ Version routing) that pointed at the removed version is
 * cleared in the same move, so the editor never leaves a dangling route behind
 * (the validator's `E_VERSION_ROUTE_MISSING` would otherwise flag it).
 */
export function removeVersion(seq: Sequence, key: number): Sequence {
  const keys = listVersionKeys(seq);
  if (keys.length <= 1 || !keys.includes(key)) return seq;
  const next = Object.fromEntries(
    Object.entries(seq.Versions).filter(([k]) => k !== String(key)),
  ) as Record<string, Version>;
  return pruneRoutesTo({ ...seq, Versions: next }, key);
}

// ---------------------------------------------------------------------------
// Version routing (MetaData context keys — docs/GSE_FORMAT.md §2.1)
// ---------------------------------------------------------------------------

/**
 * A routing context: one of GSE's out-of-combat play contexts, or the `Default`
 * fallback used when no context matches. These are the `MetaData` context keys
 * (`Storage.lua:1218 contextVersionPriority`); each holds a **version number** —
 * an integer key into the sparse `Versions` map, never a string.
 *
 * Routing is the player (or GSE's own out-of-combat version selector) choosing
 * which macro variant to run for a kind of content. It is NOT the sequence
 * reacting to the fight: GSE cannot read combat state, and a route is resolved
 * when you enter the content, not step to step.
 */
export type RoutingContext = ContextKey | "Default";

/**
 * The routing contexts in GSE's first-match-wins resolution order, with the
 * `Default` fallback last (`docs/GSE_FORMAT.md` §2.1).
 */
export const ROUTING_CONTEXTS: readonly RoutingContext[] = [...CONTEXT_KEYS, "Default"];

/** The version number a context routes to, or `undefined` when the context is unset. */
export function getRoute(seq: Sequence, context: RoutingContext): number | undefined {
  const value = (seq.MetaData as Record<string, unknown>)[context];
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
}

/**
 * Route a context to a version. The target must be an integer version key that
 * **exists** in the `Versions` map: routing to a missing version is refused (a
 * no-op), so the editor cannot mint a dangling route. The value is stored as a
 * plain number, so `@gse/core` serialises it as a CBOR unsigned integer, never a
 * string (AGENTS.md, "Integer keys stay integers").
 */
export function setRoute(seq: Sequence, context: RoutingContext, versionKey: number): Sequence {
  if (!Number.isInteger(versionKey) || !listVersionKeys(seq).includes(versionKey)) return seq;
  return { ...seq, MetaData: { ...seq.MetaData, [context]: versionKey } };
}

/** Clear a context's route; the context then falls through to `Default` in game. */
export function clearRoute(seq: Sequence, context: RoutingContext): Sequence {
  if (!Object.hasOwn(seq.MetaData, context)) return seq;
  const nextMeta = Object.fromEntries(
    Object.entries(seq.MetaData).filter(([k]) => k !== context),
  ) as Sequence["MetaData"];
  return { ...seq, MetaData: nextMeta };
}

/** Clear every context (and `Default`) that routes to a given version key. */
function pruneRoutesTo(seq: Sequence, versionKey: number): Sequence {
  const routed = ROUTING_CONTEXTS.filter((context) => getRoute(seq, context) === versionKey);
  return routed.reduce((acc, context) => clearRoute(acc, context), seq);
}

/**
 * Every context whose route points at a version that no longer exists — a
 * dangling route the validator flags as `E_VERSION_ROUTE_MISSING`. The editor
 * cannot create one (`setRoute` refuses a missing target and `removeVersion`
 * prunes), but an imported sequence may carry one, so the UI can surface it.
 */
export function danglingRoutes(seq: Sequence): RoutingContext[] {
  const keys = listVersionKeys(seq);
  return ROUTING_CONTEXTS.filter((context) => {
    const target = getRoute(seq, context);
    return target !== undefined && !keys.includes(target);
  });
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

export { BLOCK_TYPES };
export type { BlockType };

/** Fields shared by Action and Repeat, carried over when a block's `Type` flips between them. */
const ACTION_PAYLOAD_KEYS = [
  "type",
  "macro",
  "macrotext",
  "spell",
  "item",
  "action",
  "toy",
  "unit",
  "target",
  "Icon",
  "IconUserSelected",
  "Disabled",
] as const;

/** A default block of the given kind, ready to edit. */
export function newBlock(type: BlockType): GseBlock {
  switch (type) {
    case "Action":
      return { Type: "Action", type: "spell", spell: "" };
    case "Repeat":
      return { Type: "Repeat", type: "spell", spell: "", Interval: 2 };
    case "Pause":
      return { Type: "Pause", Clicks: 1 };
    case "Loop":
      return { Type: "Loop", Repeat: 1, StepFunction: "Sequential" };
    case "If":
      return { Type: "If", Variable: "", 1: [] };
    case "Embed":
      return { Type: "Embed", Sequence: "" };
  }
}

/**
 * Change a block's `Type`. Action↔Repeat carry their secure-button payload so a
 * player does not retype a spell when promoting an Action to a Repeat; every
 * other transition starts from that type's default. Loop children and If
 * branches are intentionally not carried — the shapes differ — but nothing is
 * silently lost because the change is a deliberate editor action.
 */
export function changeBlockType(block: GseBlock, type: BlockType): GseBlock {
  if (block.Type === type) return block;
  const fresh = newBlock(type);
  if (
    (type === "Action" || type === "Repeat") &&
    (block.Type === "Action" || block.Type === "Repeat")
  ) {
    const carriedEntries = ACTION_PAYLOAD_KEYS.filter((key) => Object.hasOwn(block, key)).map(
      (key) => [key, (block as Record<string, unknown>)[key]] as const,
    );
    return { ...fresh, ...Object.fromEntries(carriedEntries) } as GseBlock;
  }
  return fresh;
}

/** Set a single field on a block immutably; `undefined` deletes the key. */
export function setBlockField(block: GseBlock, field: string, value: unknown): GseBlock {
  const next: Record<string, unknown> = { ...block };
  if (value === undefined) delete next[field];
  else next[field] = value;
  return next as GseBlock;
}

/**
 * Coerce a spell/item id field: an all-digit value becomes a number (GSE stores
 * ids, ADR-0012), anything else stays a string so `=GSE.V.X()` expressions and
 * spell names an author pastes survive. An empty string clears the field.
 */
export function coerceIdField(raw: string): string | number | undefined {
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  return /^\d+$/.test(trimmed) ? Number(trimmed) : raw;
}

// --- Loop children (integer-keyed on the block, alongside string config) ---

/** A Loop block's children as an ordered array, read from its integer keys. */
export function loopChildren(block: GseBlock): GseBlock[] {
  const record = block as Record<string, unknown>;
  return integerKeysAscending(record).map((k) => record[String(k)] as GseBlock);
}

/**
 * Rewrite a Loop block's children from an ordered array. Config and unknown
 * string keys are preserved; children are re-keyed contiguously from `1` as
 * integers, so the map never gains a string key the codec would reject.
 */
export function withLoopChildren(block: GseBlock, children: GseBlock[]): GseBlock {
  const configEntries = Object.entries(block).filter(([key]) => !isCanonicalIntegerKey(key));
  const childEntries = children.map((child, index) => [String(index + 1), child] as const);
  return Object.fromEntries([...configEntries, ...childEntries]) as GseBlock;
}

// --- If branches ([1] true, [2] optional false) ---

export type IfBranch = 1 | 2;

/** An If block's branch as an array (empty when the branch is absent). */
export function ifBranch(block: GseBlock, branch: IfBranch): GseBlock[] {
  const value = (block as Record<number, unknown>)[branch];
  return Array.isArray(value) ? [...(value as GseBlock[])] : [];
}

/**
 * Rewrite an If block's branch. The true branch `[1]` always exists (empty
 * array when cleared); an emptied false branch `[2]` is removed so the model
 * matches what GSE writes.
 */
export function withIfBranch(block: GseBlock, branch: IfBranch, children: GseBlock[]): GseBlock {
  const next: Record<string, unknown> = { ...block };
  if (branch === 2 && children.length === 0) {
    delete next["2"];
  } else {
    next[String(branch)] = children;
  }
  return next as GseBlock;
}

/**
 * The dotted, 1-based block path the compiler and validator use, built as the
 * editor recurses so per-block findings and lengths line up with
 * `compileVersion` (`docs/GSE_FORMAT.md` §2.3): a top-level block is its
 * 1-based index, a Loop child appends `.n`, an If branch appends `.1`/`.2` then
 * `.n`.
 */
export function childPath(parentPath: string | undefined, index: number): string {
  const here = String(index + 1);
  return parentPath ? `${parentPath}.${here}` : here;
}

export function ifBranchPath(parentPath: string, branch: IfBranch, index: number): string {
  return `${parentPath}.${branch}.${index + 1}`;
}
