/**
 * The Commands page's form (M27-22): the fields of one `battlehoned` command, read
 * from the generated `cli.json`, and the command line their values make. The
 * words are quoted by `shellquote.ts`, under its rules: an option's value
 * goes after `=`, and positional values go after `--`. Nothing here sends a
 * value anywhere.
 */

import { BATTLEHONED } from "./command";
import cli from "@/generated/cli.json";

import { commandForms, type ShellForms } from "./shellquote";

export interface CliArgument {
  name: string;
  type: string;
  default: string;
  help: string;
}

export interface CliOption {
  names: string[];
  type: string;
  default: string;
  help: string;
}

export interface CliCommand {
  /** Its words after `battlehoned`, space separated: "addons key set". */
  command: string;
  usage: string;
  help: string[];
  arguments: CliArgument[];
  options: CliOption[];
  asks_first: boolean;
  json_models: string[];
  /** Why the command line only runs it, or null. */
  command_line_only: string | null;
}

export const COMMANDS: readonly CliCommand[] = cli.commands;

/** The command's page: "addons key set" → "/commands/addons/key/set". */
export function commandHref(command: string): string {
  return `/commands/${command.split(" ").join("/")}`;
}

export function findCommand(segments: readonly string[]): CliCommand | null {
  return COMMANDS.find((c) => c.command.split(" ").join("/") === segments.join("/")) ?? null;
}

export type FieldKind = "flag" | "text" | "integer" | "number" | "choice" | "lines";

export interface Field {
  /** The argument's name or the option's long name; unique in one command. */
  key: string;
  label: string;
  /** The option to write; absent for a positional argument. */
  option?: string;
  kind: FieldKind;
  required: boolean;
  /** A path, typed in full. */
  path: boolean;
  choices: string[];
  min?: number;
  max?: number;
  /** The default as `cli.json` words it, or null when there is none to show. */
  fallback: string | null;
  help: string;
}

const NUMERIC = /^(integer|number)(?:, (?:([\d.]+) to ([\d.]+)|at least ([\d.]+)|at most ([\d.]+)))?$/;

function field(param: CliArgument | CliOption, key: string, label: string): Field {
  const base: Field = {
    key,
    label,
    kind: "text",
    required: param.default === "required",
    path: param.type.startsWith("path"),
    choices: [],
    fallback: ["none", "off", "required", '""'].includes(param.default) ? null : param.default,
    help: param.help,
  };
  if (param.type === "flag") return { ...base, kind: "flag" };
  if (param.type.endsWith(", repeatable")) return { ...base, kind: "lines" };
  if (param.type.startsWith("one of ")) {
    return { ...base, kind: "choice", choices: param.type.slice("one of ".length).split(", ") };
  }
  const numeric = NUMERIC.exec(param.type);
  if (!numeric) return base;
  const [, kind, low, high, atLeast, atMost] = numeric;
  const min = low ?? atLeast;
  const max = high ?? atMost;
  return {
    ...base,
    kind: kind === "integer" ? "integer" : "number",
    ...(min === undefined ? {} : { min: Number(min) }),
    ...(max === undefined ? {} : { max: Number(max) }),
  };
}

/** The command's positional fields and option fields, in `cli.json`'s order. */
export function fieldsOf(command: CliCommand): { args: Field[]; options: Field[] } {
  return {
    args: command.arguments.map((a) => field(a, a.name, a.name.replace(/[[\]]|\.\.\./g, ""))),
    options: command.options.map((o) => {
      const name = o.names.find((n) => n.startsWith("--")) ?? o.names[0] ?? "";
      return { ...field(o, name, name), option: name };
    }),
  };
}

export type Values = Readonly<Record<string, string | boolean>>;

/** The values a field gives: none when left empty, one per line for a repeatable. */
function given(f: Field, values: Values): string[] {
  const value = values[f.key];
  if (typeof value !== "string") return [];
  if (f.kind === "lines") return value.split("\n").filter((line) => line !== "");
  const one = f.kind === "integer" || f.kind === "number" ? value.trim() : value;
  return one === "" ? [] : [one];
}

function range(f: Field): string {
  if (f.min !== undefined && f.max !== undefined) return ` from ${f.min} to ${f.max}`;
  if (f.min !== undefined) return ` of at least ${f.min}`;
  return f.max === undefined ? "" : ` of at most ${f.max}`;
}

function problemWith(f: Field, value: string): string | null {
  if (f.kind !== "integer" && f.kind !== "number") return null;
  const shape = f.kind === "integer" ? /^-?\d+$/ : /^-?\d+(\.\d+)?$/;
  const n = Number(value);
  const fits = shape.test(value) && n >= (f.min ?? -Infinity) && n <= (f.max ?? Infinity);
  return fits ? null : `${f.label} takes ${f.kind === "integer" ? "a whole number" : "a number"}${range(f)}.`;
}

export interface Built {
  words: string[];
  /** Why the command is not ready to run; empty when it is. */
  problems: string[];
}

/**
 * The words of `battlehoned …` for these values. A missing required value
 * stands as `<NAME>` and is named in `problems`, so it is never copied.
 */
export function buildCommand(command: CliCommand, values: Values): Built {
  const { args, options } = fieldsOf(command);
  const words = [...BATTLEHONED, ...command.command.split(" ")];
  const problems: string[] = [];
  const read = (f: Field, needed: boolean): string[] => {
    const out = given(f, values);
    if (out.length === 0 && needed) {
      problems.push(`${f.label} is required.`);
      return [`<${f.label}>`];
    }
    for (const value of out) {
      const problem = problemWith(f, value);
      if (problem) problems.push(problem);
    }
    return out;
  };

  for (const f of options) {
    const option = f.option ?? "";
    if (f.kind === "flag") {
      if (values[f.key] === true) words.push(option);
    } else {
      words.push(...read(f, f.required).map((value) => `${option}=${value}`));
    }
  }
  // Positionals are taken in order: one given after an empty one would move
  // into its place, so the empty one is then required.
  let last = -1;
  args.forEach((f, i) => {
    if (given(f, values).length > 0) last = i;
  });
  const positional = args.flatMap((f, i) => read(f, f.required || i < last));
  if (positional.length > 0) words.push("--", ...positional);
  return { words, problems };
}

/** Both shells' forms of the command, refused while it is not ready. */
export function cliForms(command: CliCommand, values: Values): ShellForms {
  const { words, problems } = buildCommand(command, values);
  const forms = commandForms(words);
  if (problems.length === 0) return forms;
  const why = problems.join(" ");
  return {
    posix: { ...forms.posix, refused: forms.posix.refused ?? why },
    powershell: { ...forms.powershell, refused: forms.powershell.refused ?? why },
  };
}
