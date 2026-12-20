/**
 * `codec/collection.ts` — assembling a Collection payload for export
 * (`docs/GSE_FORMAT.md` §3; `GSE_GUI/Export.lua:142, 456-520` at `81c48f17`).
 *
 * GSE's Advanced Export builds `{ Sequences, Variables, Macros, ElementCount }`
 * from the members the player ticks, then auto-includes every variable a
 * selected sequence depends on, transitively through each variable's own
 * dependencies (`GSE.GetTransitiveVariableDeps`, `GSE_Utils/Utils.lua:1084`).
 * Variables that cannot be found are reported, never fatal; embedded
 * sequences and macros are only hinted at, never added. Protected members
 * (`!GSE3!+` strings, Lua-truthy `noExport`) are refused here rather than
 * carried (AGENTS.md, `.claude/rules/fixtures.md`).
 *
 * Dependencies are read with the same scanner the encoder uses to populate
 * `Dependencies` (`scanDependencies`): a sequence's blocks, a variable's
 * `funct`. A stale `Dependencies` field on the model is not trusted — what is
 * exported is what the scanner finds in the exported text. The walk starts
 * from the selected sequences; when it reaches a variable the player already
 * selected it continues through that selected copy without re-adding or
 * re-counting it (`if not exportTable["Variables"][vname]`, `Export.lua:477`).
 *
 * Graded by `tests/collection-codec.graders.test.ts`.
 */
import { ProtectedContentError } from "./errors";
import {
  findProtectedString,
  hasOwn,
  isLuaTruthy,
  isPlainObject,
  isProtectedExportString,
  type PlainObject,
} from "./wire";
import { scanDependencies, sequenceBlocks } from "../dependencies";
import {
  cloneModel,
  type Collection,
  type Macro,
  PROTO_KEY,
  ReservedNameError,
  type Sequence,
  type Variable,
} from "../schema";

/** The members the player selected, keyed by name (§3: name-keyed raw tables). */
export interface CollectionMembers {
  Sequences?: Readonly<Record<string, Sequence>>;
  Variables?: Readonly<Record<string, Variable>>;
  Macros?: Readonly<Record<string, Macro>>;
}

export interface BuildCollectionOptions {
  /**
   * The player's stored variables, looked up by name for transitive inclusion
   * (`GSEVariables[name]` in `Export.lua`). `undefined` means the variable
   * does not exist and is reported under `missing`.
   */
  resolveVariable?: (name: string) => Variable | undefined;
}

export interface BuiltCollection {
  /** The §3 payload: the given members, the auto-included variables, `ElementCount`. */
  collection: Collection;
  /** Variable names auto-included by dependency, sorted. */
  included: string[];
  /** Variable names a sequence depends on that could not be resolved, sorted. */
  missing: string[];
}

type Group = "Sequences" | "Variables" | "Macros";

function clip(text: string, max = 40): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * A member (selected, or resolved as a dependency) that may be carried: a
 * plain table with no `!GSE3!+` string anywhere and no Lua-truthy `noExport`
 * (`MetaData.noExport` for a sequence).
 *
 * @throws ProtectedContentError for protected content.
 * @throws TypeError for anything that is not a plain model object.
 */
function admissible(member: unknown, group: Group, where: string): PlainObject {
  if (typeof member === "string" && isProtectedExportString(member)) {
    throw new ProtectedContentError(
      `${where} is a protected (!GSE3!+) export and is never carried in a collection`,
    );
  }
  if (!isPlainObject(member)) {
    throw new TypeError(`buildCollection(): ${where} is not a plain model object`);
  }
  const protectedAt = findProtectedString(member);
  if (protectedAt !== undefined) {
    throw new ProtectedContentError(
      `Protected (!GSE3!+) content at ${where}.${clip(protectedAt, 80)} is never exported`,
    );
  }
  const owner = group === "Sequences" ? member["MetaData"] : member;
  if (isPlainObject(owner) && hasOwn(owner, "noExport") && isLuaTruthy(owner["noExport"])) {
    throw new ProtectedContentError(
      `${where} is marked noExport (protected content) and is never exported`,
    );
  }
  return member;
}

/**
 * The selected members of one group, each checked, in the caller's order.
 *
 * @throws ReservedNameError for a member named `__proto__`, as the schema
 *   would (`E_RESERVED_NAME`); it is never silently dropped or counted.
 */
function selected(
  members: Readonly<Record<string, unknown>> | undefined,
  group: Group,
): PlainObject {
  if (members === undefined) return {};
  if (!isPlainObject(members)) {
    throw new TypeError(`buildCollection(): ${group} must be a name-keyed record of members`);
  }
  if (hasOwn(members, PROTO_KEY)) throw new ReservedNameError(`${group}.${PROTO_KEY}`);
  return Object.fromEntries(
    Object.keys(members).map((name): [string, PlainObject] => [
      name,
      admissible(members[name], group, `${group}.${clip(name)}`),
    ]),
  );
}

/** The variables a variable's `funct` references — what its exported `Dependencies` will say. */
function variableDependencies(variable: PlainObject): string[] {
  const funct = typeof variable["funct"] === "string" ? variable["funct"] : "";
  return scanDependencies({ funct }).Variables;
}

/**
 * Assemble a Collection payload the way GSE's export window does, so that
 * `encode("collection", built.collection)` carries everything the import
 * needs. The result shares nothing with the inputs.
 *
 * @throws ProtectedContentError for a `!GSE3!+` member, a member marked
 *   `noExport`, or a resolved dependency that is protected.
 * @throws TypeError for a member that is not a plain model object.
 */
export function buildCollection(
  members: CollectionMembers,
  options: BuildCollectionOptions = {},
): BuiltCollection {
  if (members === null || typeof members !== "object") {
    throw new TypeError("buildCollection(): members must be a plain object");
  }
  const sequences = selected(members.Sequences, "Sequences");
  const variables = selected(members.Variables, "Variables");
  const macros = selected(members.Macros, "Macros");
  const resolveVariable = options.resolveVariable ?? (() => undefined);

  // GSE.GetTransitiveVariableDeps: a queue seeded from each selected
  // sequence's variable references, each name visited once.
  const queued = new Set<string>();
  const queue: string[] = [];
  const enqueue = (names: readonly string[]): void => {
    for (const name of names) {
      if (queued.has(name)) continue;
      queued.add(name);
      queue.push(name);
    }
  };
  for (const name of Object.keys(sequences)) {
    enqueue(scanDependencies(sequenceBlocks(sequences[name])).Variables);
  }

  const includedEntries: [string, PlainObject][] = [];
  const missing: string[] = [];
  for (let i = 0; i < queue.length; i += 1) {
    const name = queue[i] as string;
    if (hasOwn(variables, name)) {
      // Ticked by the player: not re-added, not re-counted; its own
      // references still extend the walk.
      enqueue(variableDependencies(variables[name] as PlainObject));
      continue;
    }
    const stored = resolveVariable(name);
    if (stored === undefined) {
      missing.push(name);
      continue;
    }
    const variable = admissible(stored, "Variables", `the dependency variable ${clip(name)}`);
    includedEntries.push([name, variable]);
    enqueue(variableDependencies(variable));
  }

  includedEntries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const included = includedEntries.map(([name]) => name);
  missing.sort();

  // A new export: every Variable member, selected or auto-included, is
  // stamped `objectType = "VARIABLE"` so GSE's import routes it as a variable
  // (`Utils.lua:533-541`; §1.3). The encoder itself never injects it — a
  // decoded member re-emits exactly what it carried (§4.1 verify note).
  const selectedEntries = Object.keys(variables).map((name): [string, PlainObject] => [
    name,
    variables[name] as PlainObject,
  ]);
  const allVariables = Object.fromEntries(
    [...selectedEntries, ...includedEntries].map(([name, variable]): [string, PlainObject] => [
      name,
      { ...variable, objectType: "VARIABLE" },
    ]),
  );
  const elementCount =
    Object.keys(sequences).length + Object.keys(allVariables).length + Object.keys(macros).length;

  const collection = cloneModel({
    Sequences: sequences,
    Variables: allVariables,
    Macros: macros,
    ElementCount: elementCount,
  }) as Collection;

  return { collection, included, missing };
}
