/**
 * The addons page's changes as plans (M27-19): each action's body for
 * `/api/plans`, in the shapes `generated/plans.ts` types and
 * `battlehoned.syncplan` validates. A builder returns null for a value
 * `syncplan` would refuse (the checks here repeat its text rules and bounds,
 * so a plan the site queues is one the database and `battlehoned sync apply` take);
 * the button then is not drawn, and the copied command stays.
 *
 * The page's actions are made in `lib/addons.ts` as commands. `planForAction`
 * reads the plan back from a command's own words, which the same module
 * quotes for a POSIX shell (`splitCommand` undoes exactly that quoting), so no
 * second list of actions can drift from the first. A command it does not know
 * has no plan.
 */

import { BATTLEHONED } from "@/lib/command";
import type { Plan } from "@/lib/plans";
import { PROFILE_NAME, profilePlan } from "@/lib/plans";
import { copySafe } from "@/lib/safetext";

/** `syncplan.MAX_UPDATE_ADDONS`. */
export const MAX_UPDATE_ADDONS = 200;
/** `syncplan.MAX_SV_KEYS` and `MAX_SV_KEY_CHARS`. */
export const MAX_SV_KEYS = 32;
export const MAX_SV_KEY_CHARS = 512;

/** `syncplan.SnapshotId`: a full id, never a prefix, `latest` or `~N`. */
export const SNAPSHOT_ID = /^[0-9]{8}T[0-9]{6}\.[0-9]{6}Z-[0-9a-f]{8}$/;

/** `syncplan.AddonName`: a folder name. */
export function isAddonName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.length >= 1 &&
    name.length <= 128 &&
    copySafe(name) &&
    !/[/\\]/.test(name) &&
    name !== "." &&
    name !== ".."
  );
}

/** `syncplan.SvAddonName`: the name before `.lua`. */
export function isSvAddonName(name: unknown): name is string {
  return isAddonName(name) && !name.includes(":");
}

/** `syncplan.SvFileName`: `<name>.lua`, never a path, a drive or a stream. */
export function isSvFile(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.length >= 5 &&
    name.length <= 132 &&
    copySafe(name) &&
    !/[/\\:]/.test(name) &&
    name.toLowerCase().endsWith(".lua")
  );
}

/** `syncplan.Character`: `<realm folder>/<character folder>`. */
export function isCharacterSpec(spec: unknown): spec is string {
  return (
    typeof spec === "string" &&
    copySafe(spec) &&
    /^[^/\\]{1,64}\/[^/\\]{1,64}$/.test(spec)
  );
}

export function isSnapshotId(id: unknown): id is string {
  return typeof id === "string" && SNAPSHOT_ID.test(id);
}

/** Folders to update, named, as `addons_update` takes them: distinct without case, at most 200. */
export function updatePlan(folders: readonly string[]): Plan | null {
  if (
    folders.length === 0 ||
    folders.length > MAX_UPDATE_ADDONS ||
    !folders.every(isAddonName)
  )
    return null;
  if (new Set(folders.map((f) => f.toLowerCase())).size !== folders.length)
    return null;
  return { kind: "addons_update", body: { addons: [...folders], all: false } };
}

/** Every addon battlehoned installed (`addons update --all`). */
export function updateAllPlan(): Plan {
  return { kind: "addons_update", body: { addons: [], all: true } };
}

export function pinPlan(addon: string, pinned: boolean): Plan | null {
  return isAddonName(addon)
    ? { kind: "addons_pin", body: { addon, pinned } }
    : null;
}

/** The "Load out of date AddOns" box ticked (`cvar set checkAddonVersion 0`). */
export function loadOutOfDatePlan(): Plan {
  return { kind: "cvar_set", body: { name: "checkAddonVersion", value: "0" } };
}

/** Saved data no addon declares, all of it or one addon's. */
export function removeOrphansPlan(addon: string | null): Plan | null {
  if (addon !== null && !isSvAddonName(addon)) return null;
  return { kind: "sv_remove_orphans", body: { character: null, addon } };
}

/** A copy of every addon, as the `addons` preset (`profile save --preset=addons`). */
export function saveAddonsPlan(profile: string): Plan | null {
  return PROFILE_NAME.test(profile)
    ? { kind: "profile_save", body: { profile, presets: ["addons"] } }
    : null;
}

/** A copy put back: the `profile` plan of a name the player kept. */
export function restoreCopyPlan(profile: string): Plan | null {
  return profilePlan(profile);
}

// ─── the sv merge form ─────────────────────────────────────────────────────

export interface MergeInput {
  character: string;
  file: string;
  /** Where the values come from. */
  source: "character" | "snapshot" | "keys";
  sourceCharacter: string;
  sourceSnapshot: string;
  base: string;
  /** One `SRC=DST` per line. */
  keys: string;
  replace: boolean;
  take: "" | "ours" | "theirs";
}

/** The `--key` strings of a text box: its non-empty lines, each trimmed of a trailing carriage return only. */
export function mergeKeys(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.replace(/\r$/, ""))
    .filter((l) => l.trim() !== "");
}

/** The input with the single-line fields trimmed: the form keeps what is typed (a realm folder may hold a space) and trims here. */
export function trimmedInput(input: MergeInput): MergeInput {
  return {
    ...input,
    character: input.character.trim(),
    file: input.file.trim(),
    sourceCharacter: input.sourceCharacter.trim(),
    sourceSnapshot: input.sourceSnapshot.trim(),
    base: input.base.trim(),
  };
}

/** Why a merge cannot be queued as it stands: every problem, in words; empty when `mergePlan` builds one. */
export function mergeProblems(raw: MergeInput): string[] {
  const input = trimmedInput(raw);
  const problems: string[] = [];
  const keys = mergeKeys(input.keys);
  if (!isCharacterSpec(input.character))
    problems.push(
      "Name the character to merge into as realm folder/character folder.",
    );
  if (!isSvFile(input.file))
    problems.push(
      "Name the file by its own name, such as Details.lua: no folder, drive or stream.",
    );
  if (input.source === "character" && !isCharacterSpec(input.sourceCharacter)) {
    problems.push(
      "Name the character to merge from as realm folder/character folder.",
    );
  }
  if (input.source === "snapshot") {
    if (!isSnapshotId(input.sourceSnapshot))
      problems.push("The snapshot to merge from is a full snapshot id.");
    if (input.base !== "" && !isSnapshotId(input.base))
      problems.push("The base snapshot is a full snapshot id.");
  }
  if (keys.length > MAX_SV_KEYS) problems.push(`At most ${MAX_SV_KEYS} keys.`);
  if (keys.some((k) => k.length > MAX_SV_KEY_CHARS || !copySafe(k))) {
    problems.push(
      `A key is one line of at most ${MAX_SV_KEY_CHARS} characters, with no control characters.`,
    );
  }
  if (input.source === "keys" && keys.length === 0)
    problems.push("Give at least one key, SRC=DST, to merge within the file.");
  if (input.replace) {
    if (keys.length === 0) problems.push("Replace needs keys.");
    if (input.source === "snapshot" && input.base !== "")
      problems.push("Replace does not go with a base snapshot.");
  }
  return problems;
}

/** The `sv_merge` body, or null when `mergeProblems` names something. */
export function mergePlan(raw: MergeInput): Plan | null {
  if (mergeProblems(raw).length > 0) return null;
  const input = trimmedInput(raw);
  const snapshot = input.source === "snapshot";
  return {
    kind: "sv_merge",
    body: {
      character: input.character,
      file: input.file,
      source_character:
        input.source === "character" ? input.sourceCharacter : null,
      source_snapshot: snapshot ? input.sourceSnapshot : null,
      base: snapshot && input.base !== "" ? input.base : null,
      keys:
        input.source === "keys" || input.keys.trim() !== ""
          ? mergeKeys(input.keys)
          : [],
      replace: input.replace,
      take: input.take === "" ? null : input.take,
    },
  };
}

// ─── reading a plan back from a command ──────────────────────────────────

/** Words of a POSIX command as `shellquote.posixWord` wrote them: bare, or in single quotes with `'\''`. */
export function splitCommand(command: string): string[] | null {
  const words: string[] = [];
  let word: string | null = null;
  let i = 0;
  while (i < command.length) {
    const ch = command.charAt(i);
    if (ch === " ") {
      if (word !== null) words.push(word);
      word = null;
      i += 1;
    } else if (ch === "'") {
      const end = command.indexOf("'", i + 1);
      if (end < 0) return null;
      word = (word ?? "") + command.slice(i + 1, end);
      i = end + 1;
    } else if (ch === "\\" && command.charAt(i + 1) === "'") {
      word = (word ?? "") + "'";
      i += 2;
    } else {
      word = (word ?? "") + ch;
      i += 1;
    }
  }
  if (word !== null) words.push(word);
  return words;
}

const PREFIX = [...BATTLEHONED];

/** An action's command, as it is written: the words after `battlehoned`, or null when it is not one the page made. */
function wordsAfterPrefix(command: string): string[] | null {
  const words = splitCommand(command);
  if (!words || PREFIX.some((p, i) => words[i] !== p)) return null;
  return words.slice(PREFIX.length);
}

/** The words after the command, without its `--flavor=` option; words after `--` are positional and all kept. */
function argsOf(w: string[]): string[] {
  const at = w.indexOf("--");
  const head = (at < 0 ? w.slice(2) : w.slice(2, at)).filter((x) => !isFlavor(x));
  return at < 0 ? head : [...head, ...w.slice(at)];
}

const isFlavor = (w: string | undefined) =>
  w !== undefined && w.startsWith("--flavor=");

/**
 * The plan of one of the page's commands, or null when no plan carries it
 * (a per-addon copy names subtrees a plan cannot; an install of a missing
 * dependency names a repository a plan does not take). A plan names no game
 * folder: `battlehoned sync apply` picks it on the player's computer.
 */
export function planForCommand(command: string): Plan | null {
  const w = wordsAfterPrefix(command);
  if (!w) return null;
  const [a, b] = w;
  if (a === "addons" && b === "update") {
    const rest = argsOf(w);
    if (rest.length === 1 && rest[0] === "--all") return updateAllPlan();
    return rest[0] === "--" ? updatePlan(rest.slice(1)) : null;
  }
  if (a === "addons" && b === "pin") {
    const rest = argsOf(w);
    const off = rest[0] === "--off";
    const named = off ? rest.slice(1) : rest;
    return named.length === 2 && named[0] === "--"
      ? pinPlan(named[1] ?? "", !off)
      : null;
  }
  if (a === "cvar" && b === "set") {
    const rest = argsOf(w);
    return rest.join(" ") === "-- checkAddonVersion 0"
      ? loadOutOfDatePlan()
      : null;
  }
  if (a === "sv" && b === "remove-orphans") {
    const rest = argsOf(w);
    if (rest.length === 0) return removeOrphansPlan(null);
    const only = rest[0] ?? "";
    return rest.length === 1 && only.startsWith("--addon=")
      ? removeOrphansPlan(only.slice("--addon=".length))
      : null;
  }
  if (a === "profile" && b === "save") {
    const rest = argsOf(w);
    return rest.length === 3 &&
      rest[0] === "--preset=addons" &&
      rest[1] === "--"
      ? saveAddonsPlan(rest[2] ?? "")
      : null;
  }
  return null;
}

/** Whether a command lists the copies the player kept (`profile list`): where Restore… takes a name. */
export function isProfileList(command: string): boolean {
  const w = wordsAfterPrefix(command);
  return w !== null && w.length === 2 && w[0] === "profile" && w[1] === "list";
}

/** The `--flavor=` word of a command, to give a sibling command the same game folder. */
export function flavorOf(command: string): string | null {
  const w = wordsAfterPrefix(command);
  const at = w?.indexOf("--") ?? -1;
  const word = (at < 0 ? w : w?.slice(0, at))?.find(isFlavor);
  return word ? word.slice("--flavor=".length) : null;
}

/** The addon a `addons pin` command names, or null. */
export function pinnedAddon(command: string): string | null {
  const w = wordsAfterPrefix(command);
  if (!w || w[0] !== "addons" || w[1] !== "pin" || w.includes("--off"))
    return null;
  const at = w.indexOf("--");
  return at >= 0 && w.length === at + 2 ? (w[at + 1] ?? null) : null;
}

/**
 * A React key for a button that queues `plan`: a new plan is a new button, so
 * a "Queued" it showed for the previous plan is never shown for this one.
 */
export function planKey(plan: Plan): string {
  return `${plan.kind}:${JSON.stringify(plan.body)}`;
}
