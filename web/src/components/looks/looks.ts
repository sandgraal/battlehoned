/**
 * Saved looks (M27-21): the synced `looks list` report, two looks compared as
 * `battlehoned looks compare` does, and the `looks_save` plan an edit becomes. A
 * look is ids only here; the site reads no game table and renders nothing.
 */

import { BATTLEHONED } from "@/lib/command";
import type { LooksSavePlan } from "@/generated/plans";
import { CLASSES, raceByToken } from "@/lib/gamenames";
import { visible } from "@/lib/safetext";

/** `syncplan.MAX_LOOK_CHOICES`. */
export const MAX_LOOK_CHOICES = 500;
/** A look's name as `syncplan.SaveName` takes it. */
export const SAVE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** An id as `syncplan.ChoiceKey` takes it. */
const ID = /^[0-9]{1,9}$/;

export interface SavedLookView {
  name: string;
  raceId: number;
  bodyType: number;
  classId: number | null;
  /** Option id to choice id, in the look's own order. */
  choices: [number, number][];
  build: string;
}

type Obj = Record<string, unknown>;

const rec = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const isId = (v: unknown): v is number => typeof v === "number" && ID.test(String(v));

/** Whether `looks list` is a report this page can read. */
export function isLooksList(body: Obj): boolean {
  return Array.isArray(body.looks) && Array.isArray(body.damaged);
}

export function readLooks(report: unknown): { looks: SavedLookView[]; damaged: { file: string; error: string }[] } {
  const r = rec(report);
  const looks: SavedLookView[] = [];
  for (const saved of (Array.isArray(r.looks) ? r.looks : []).map(rec)) {
    const look = rec(saved.look);
    const { name, race_id, body_type, class_id } = look;
    if (typeof name !== "string" || !isId(race_id) || !isId(body_type)) continue;
    const choices: [number, number][] = [];
    for (const [option, choice] of Object.entries(rec(look.choices))) {
      if (ID.test(option) && isId(choice)) choices.push([Number(option), choice]);
    }
    looks.push({
      name,
      raceId: race_id,
      bodyType: body_type,
      classId: isId(class_id) ? class_id : null,
      choices,
      build: visible(saved.saved_build),
    });
  }
  const damaged = (Array.isArray(r.damaged) ? r.damaged : [])
    .map(rec)
    .map((d) => ({ file: visible(d.file), error: visible(d.error) }));
  return { looks, damaged };
}

export function raceName(raceId: number): string {
  const found = raceByToken(raceId);
  return found ? `${found.name} (${raceId})` : String(raceId);
}

/** The classic client's class ids (`ChrClasses`), for the classes `gamenames` names. */
const CLASS_IDS: Record<number, string> = {
  1: "WARRIOR",
  2: "PALADIN",
  3: "HUNTER",
  4: "ROGUE",
  5: "PRIEST",
  6: "DEATHKNIGHT",
  7: "SHAMAN",
  8: "MAGE",
  9: "WARLOCK",
  11: "DRUID",
};

export function className(classId: number | null): string {
  if (classId === null) return "not given";
  const found = CLASSES.find((c) => c.token === CLASS_IDS[classId]);
  return found ? `${found.name} (${classId})` : String(classId);
}

export interface LooksComparison {
  sameRace: boolean;
  sameBodyType: boolean;
  sameClass: boolean;
  same: { option: number; choice: number }[];
  different: { option: number; a: number | null; b: number | null }[];
}

export function compareLooks(a: SavedLookView, b: SavedLookView): LooksComparison {
  const left = new Map(a.choices);
  const right = new Map(b.choices);
  const out: LooksComparison = {
    sameRace: a.raceId === b.raceId,
    sameBodyType: a.bodyType === b.bodyType,
    sameClass: a.classId === b.classId,
    same: [],
    different: [],
  };
  for (const option of new Set([...left.keys(), ...right.keys()])) {
    const x = left.get(option) ?? null;
    const y = right.get(option) ?? null;
    if (x !== null && x === y) out.same.push({ option, choice: x });
    else out.different.push({ option, a: x, b: y });
  }
  return out;
}

/** The form's text, as typed. */
export interface Draft {
  name: string;
  raceId: string;
  bodyType: string;
  classId: string;
  rows: { option: string; choice: string }[];
  replace: boolean;
}

export function draftOf(look: SavedLookView | null): Draft {
  return {
    name: look?.name ?? "",
    raceId: look ? String(look.raceId) : "1",
    bodyType: look ? String(look.bodyType) : "0",
    classId: look?.classId === null || look === null ? "" : String(look.classId),
    rows: (look?.choices ?? []).map(([option, choice]) => ({ option: String(option), choice: String(choice) })),
    replace: false,
  };
}

/** Why the draft cannot be saved, in the player's words; a row left empty is ignored. */
export function draftProblems(draft: Draft): string[] {
  const out: string[] = [];
  if (!SAVE_NAME.test(draft.name)) {
    out.push("Give the look a name of letters, digits, dots, dashes and underscores, starting with a letter or digit.");
  }
  if (!ID.test(draft.raceId)) out.push("The race is a number.");
  if (draft.bodyType !== "0" && draft.bodyType !== "1") out.push("The body type is 0 or 1.");
  if (draft.classId && !ID.test(draft.classId)) out.push("The class is a number, or empty.");
  const filled = draft.rows.filter((r) => r.option || r.choice);
  if (filled.some((r) => !ID.test(r.option) || !ID.test(r.choice))) {
    out.push("Each choice is two numbers: the option id and the choice id.");
  }
  if (new Set(filled.map((r) => Number(r.option))).size !== filled.length) out.push("An option is given twice.");
  if (filled.length > MAX_LOOK_CHOICES) out.push(`A look holds at most ${MAX_LOOK_CHOICES} choices.`);
  return out;
}

/** The `looks_save` body, or null while the draft has a problem. */
export function savePlanBody(draft: Draft): LooksSavePlan | null {
  if (draftProblems(draft).length) return null;
  const choices: Record<string, number> = {};
  for (const row of draft.rows) {
    if (row.option) choices[String(Number(row.option))] = Number(row.choice);
  }
  return {
    name: draft.name,
    race_id: Number(draft.raceId),
    body_type: Number(draft.bodyType),
    class_id: draft.classId ? Number(draft.classId) : null,
    choices,
    replace: draft.replace,
  };
}

/** The draft as a look, to compare before it is saved; null while it has a problem. */
export function draftLook(draft: Draft): SavedLookView | null {
  const body = savePlanBody({ ...draft, name: draft.name && SAVE_NAME.test(draft.name) ? draft.name : "edit" });
  if (!body) return null;
  return {
    name: draft.name,
    raceId: body.race_id,
    bodyType: body.body_type,
    classId: body.class_id,
    choices: Object.entries(body.choices).map(([o, c]) => [Number(o), c]),
    build: "",
  };
}

/** `battlehoned looks save` for the same look, as words. */
export function saveWords(body: LooksSavePlan): string[] {
  return [
    ...BATTLEHONED,
    "looks",
    "save",
    `--race=${body.race_id}`,
    `--sex=${body.body_type}`,
    ...(body.class_id === null ? [] : [`--class=${body.class_id}`]),
    ...Object.entries(body.choices).map(([option, choice]) => `--choice=${option}=${choice}`),
    ...(body.replace ? ["--replace"] : []),
    "--",
    body.name,
  ];
}
