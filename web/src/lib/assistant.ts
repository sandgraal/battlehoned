/**
 * The character page's sims and assistant panels (M27-13): the shape checks
 * for `char sim-export` and `char advise`, the WoWSims address rule, and the
 * reading of a proposal file the player drops on the page.
 *
 * A dropped file is text an assistant wrote, so it is data: it is read with a
 * TOML parser in the browser, checked, and at most queued as a `proposal`
 * plan. The page is not the validator: `battlehoned` checks every change again
 * against the character's own data before it shows the plan on the player's
 * computer.
 */

import { BATTLEHONED } from "./command";
import { parse, TomlError } from "smol-toml";

import { planCharacter, proposalPlan, type Plan } from "./plans";
import { MAX_CHANGES, OP_FIELDS, proposalProblems, type Change } from "./proposal";
import { visible } from "./safetext";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date);
}

// ─── the synced reports ─────────────────────────────────────────────────────

function isLeftOut(v: unknown): boolean {
  return Array.isArray(v) && v.every((e) => isRecord(e) && typeof e.what === "string" && typeof e.why === "string");
}

/** What the sims panel reads of a `char sim-export` body. */
export function isSimExport(body: Record<string, unknown>): boolean {
  const { sim, link } = body;
  return (
    isRecord(sim) &&
    typeof sim.text === "string" &&
    isLeftOut(sim.left_out) &&
    isRecord(link) &&
    (typeof link.url === "string" || link.url === null) &&
    (typeof link.why === "string" || link.why === null) &&
    isLeftOut(link.left_out)
  );
}

/** What the assistant panel reads of a `char advise` body. */
export function isAdvise(body: Record<string, unknown>): boolean {
  return (
    typeof body.text === "string" &&
    typeof body.character === "string" &&
    Array.isArray(body.sections) &&
    body.sections.every((s) => isRecord(s) && typeof s.name === "string" && typeof s.included === "boolean")
  );
}

/** WoWSims' origin, as `link_sites.toml` gives it (a unit test holds the two together). */
export const WOWSIMS_ORIGIN = "https://www.wowsims.com";

/**
 * A report's address, only when it is https:, on exactly WoWSims' origin, with
 * no user name or password, and written back unchanged by the URL parser.
 */
export function wowsimsUrl(url: unknown): string | null {
  if (typeof url !== "string" || !url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.origin !== WOWSIMS_ORIGIN || u.username || u.password) return null;
  return u.toString() === url ? url : null;
}

// ─── a dropped proposal file ────────────────────────────────────────────────

/** A larger file is refused unread (`proposal.MAX_BYTES`). */
export const MAX_PROPOSAL_BYTES = 1 << 20;

/** The character this page is of, as its reports name it: `<realm folder>/<character folder>`. */
export function reportCharacter(...specs: (string | null | undefined)[]): string | null {
  for (const spec of specs) {
    const good = planCharacter(spec ?? null);
    if (good !== null) return good;
  }
  return null;
}

export type ProposalRead =
  | { ok: false; problems: string[] }
  /** `plan` is null when the page does not know which character folder it shows. */
  | { ok: true; character: string; changes: Change[]; plan: Plan | null };

const MACRO_ID = /^[0-9A-Fa-f]{1,32}$/;

function isOp(op: unknown): op is Change["op"] {
  return typeof op === "string" && Object.hasOwn(OP_FIELDS, op);
}

/** One `[[change]]` table as a change, or every reason it is not one. */
function readChange(entry: unknown, n: number): Change | string[] {
  const at = `Change ${n}`;
  if (!isRecord(entry)) return [`${at}: it is not a [[change]] table`];
  const op = entry.op;
  if (op === "patch") return [`${at}: an addon patch cannot be queued from the site; apply this file on your computer`];
  if (!isOp(op)) return [`${at}: op must be one of ${Object.keys(OP_FIELDS).join(", ")}`];
  const fields: readonly string[] = OP_FIELDS[op];
  const problems: string[] = [];
  for (const key of Object.keys(entry)) {
    if (key !== "op" && !fields.includes(key)) problems.push(`${at} (${op}): ${visible(key)} is not one of its fields`);
  }
  const out: Record<string, string> = { op };
  for (const field of fields) {
    const value = Object.hasOwn(entry, field) ? entry[field] : undefined;
    if (value === undefined) problems.push(`${at} (${op}): ${field} is missing`);
    else if (typeof value !== "string") problems.push(`${at} (${op}): ${field} must be text in quotes`);
    else out[field] = value;
  }
  if (out.scope !== undefined && out.scope !== "account" && out.scope !== "character") {
    problems.push(`${at} (${op}): scope must be account or character`);
  }
  if (out.id !== undefined && !MACRO_ID.test(out.id)) {
    problems.push(`${at} (${op}): id is not a macro id`);
  }
  if (problems.length > 0) return problems;
  // `name` is for the page's words only where the file gives none.
  if (op === "macro set" || op === "macro remove") out.name = out.id ?? "";
  return out as unknown as Change;
}

/** What two changes may not both change (the `conflict` rule), or null. */
function target(c: Change): string | null {
  if (c.op === "bind" || c.op === "unbind") return `key ${c.key}`;
  if (c.op === "macro add") return null;
  return `${c.scope} macro ${c.id}`;
}

/**
 * A proposal file's text, read and checked, with every problem found. `spec`
 * is the page's character (`reportCharacter`), or null when nothing synced
 * names it.
 */
export function readProposal(text: string, spec: string | null): ProposalRead {
  let doc: unknown;
  try {
    doc = parse(text);
  } catch (e) {
    const where = e instanceof TomlError ? ` (line ${e.line})` : "";
    const why = e instanceof Error ? (e.message.split("\n", 1)[0] ?? "") : "";
    return { ok: false, problems: [`This is not a proposal file${where}: ${visible(why)}`] };
  }
  if (!isRecord(doc)) return { ok: false, problems: ["This is not a proposal file."] };

  const problems: string[] = [];
  for (const key of Object.keys(doc)) {
    if (key !== "character" && key !== "change") problems.push(`${visible(key)} is not part of a proposal`);
  }
  const character = typeof doc.character === "string" ? doc.character : null;
  if (character === null) problems.push('It does not name its character (character = "Name-Realm").');
  const folder = spec?.split("/")[1] ?? null;
  if (character !== null && folder !== null && character !== folder) {
    problems.push(`It is for ${visible(character)}, and this page is ${visible(folder)}.`);
  }
  const list: unknown[] = Array.isArray(doc.change) ? doc.change : [];
  if (list.length === 0) problems.push("It lists no [[change]].");
  if (list.length > MAX_CHANGES) {
    problems.push(`It lists more than ${MAX_CHANGES} changes.`);
    return { ok: false, problems };
  }

  const changes: Change[] = [];
  /** Each change's number in the file, by its place in `changes`. */
  const numbers: number[] = [];
  const seen = new Set<string>();
  list.forEach((entry, i) => {
    const read = readChange(entry, i + 1);
    if (Array.isArray(read)) {
      problems.push(...read);
      return;
    }
    const key = target(read);
    if (key !== null && seen.has(key)) problems.push(`Change ${i + 1}: the ${visible(key)} is changed twice`);
    if (key !== null) seen.add(key);
    changes.push(read);
    numbers.push(i + 1);
  });
  if (character !== null) {
    for (const p of proposalProblems(character, changes)) {
      problems.push(p.index === null ? p.text : `Change ${numbers[p.index] ?? 0}: ${p.text}`);
    }
  }
  if (problems.length > 0 || character === null) return { ok: false, problems };
  return { ok: true, character, changes, plan: proposalPlan(spec, character, changes) };
}

/** A dropped file's size and encoding, then `readProposal`. */
export async function readProposalFile(file: Blob, spec: string | null): Promise<ProposalRead> {
  if (file.size > MAX_PROPOSAL_BYTES) {
    return { ok: false, problems: ["The file is larger than 1 MiB, too large for a proposal."] };
  }
  let text: string;
  try {
    // A byte-order mark is kept, so the page refuses what battlehoned refuses.
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
  } catch {
    return { ok: false, problems: ["The file could not be read as UTF-8 text."] };
  }
  return readProposal(text, spec);
}

/** The local command that checks a proposal again, shows its plan and asks before writing. */
export function applyWords(changes: Change[], fileName: string, spec: string | null): string[] {
  const keys = changes.some((c) => "key" in c);
  // A file name is never read as an option.
  const file = fileName.startsWith("-") ? `./${fileName}` : fileName;
  return [
    ...BATTLEHONED,
    ...(keys ? ["binds", "coach"] : ["macros", "fix"]),
    "--apply",
    file,
    ...(spec ? ["--character", spec] : []),
  ];
}
