/**
 * Copying another character's keys (M27-14): this character's `char binds`
 * against another's, as a proposal's changes (`lib/proposal`). Pure functions,
 * unit-tested in tests/unit/copybinds.test.ts.
 *
 * A change binds a key to a command; it moves nothing on the action bars, so
 * after a copy a key presses whatever this character's own button holds. A
 * command may be bound only if this character's lab-addon record lists it (the
 * local check refuses any other), and a key bound straight to a spell, item,
 * macro or click is never changed. A key the other character's report does not
 * name is left as it is here.
 *
 * A record may leave bindings out, counted with no list (`keys_left_out`,
 * `commands_left_out`). Then a key this character's report does not name is not
 * known to be free, and is not bound over.
 *
 * Macros are never part of the keys' changes. A macro is a change of its own,
 * returned together with its whole text, so a page cannot offer one it has not
 * the text of to show. Only character macros are offered: account macros are
 * the account's own.
 */

import { arr, rec, str } from "./character";
import { bindableCommand, commandWords, proposableKey } from "./keybinds";
import { changeProblem, type Change } from "./proposal";
import { visible, visibleLines } from "./safetext";

// ─── keys ────────────────────────────────────────────────────────────────────

interface Row {
  /** The binding command; null for a cleared key. */
  command: string | null;
  does: string;
  recorded: boolean;
  disagrees: boolean;
}

function rows(report: unknown): Map<string, Row> {
  const out = new Map<string, Row>();
  for (const item of arr(rec(report).keys)) {
    const k = rec(item);
    const key = str(k.key);
    const command = str(k.command);
    if (!key || command === null || out.has(key)) continue;
    out.set(key, {
      command: command === "NONE" || command === "" ? null : command,
      does: str(k.does) ?? "",
      recorded: arr(k.sources).includes("record"),
      disagrees: k.disagrees === true,
    });
  }
  return out;
}

/** One key that would change here. The words are shown text; `change` holds the raw values. */
export interface KeyDiff {
  change: Change;
  key: string;
  here: string;
  hereDoes: string;
  theirs: string;
  theirsDoes: string;
  /** What this character's own button holds for the new command. */
  willDo: string;
  /** Their bindings file and their record do not say the same. */
  disagrees: boolean;
}

export type SkipReason = "key-name" | "theirs-direct" | "not-recorded" | "here-direct" | "here-unknown";

export const SKIP_WORDS: Record<SkipReason, string> = {
  "key-name": "not a key name a proposal can write",
  "theirs-direct": "theirs runs a spell, item, macro or click bound straight to the key, which a proposal cannot bind",
  "not-recorded": "this character's lab-addon record does not list that command",
  "here-unknown": "this character's record left some bindings out, so battlehoned cannot tell that this key is free",
  "here-direct": "here it runs a spell, item, macro or click bound straight to the key, which a copy never changes",
};

export interface Skipped {
  key: string;
  theirs: string;
  reason: SkipReason;
}

export interface BindsDiff {
  changed: KeyDiff[];
  skipped: Skipped[];
  /** Their keys that already do the same here. */
  same: number;
  /** Keys here with something on them that their report does not name. */
  onlyHere: number;
  /** Their record left bindings out, so a key their report does not name may not be free there. */
  theirsLeftOut: boolean;
}

const NOTHING = "nothing";

function leftOut(report: unknown): boolean {
  const r = rec(report);
  return [r.keys_left_out, r.commands_left_out].some((n) => typeof n === "number" && n > 0);
}

/** What a record says a key does, without the game build numbers it was judged against. */
const doesWords = (does: unknown): string =>
  visible(typeof does === "string" ? does.replace(/ \(interface code [^)]*\)/, "") : does);

export function diffBinds(mine: unknown, theirs: unknown): BindsDiff {
  const here = rows(mine);
  const there = rows(theirs);
  const recorded = new Map<string, string>();
  for (const r of here.values()) if (r.recorded && r.command !== null) recorded.set(r.command, r.does);

  const out: BindsDiff = { changed: [], skipped: [], same: 0, onlyHere: 0, theirsLeftOut: leftOut(theirs) };
  const hereLeftOut = leftOut(mine);
  for (const [key, t] of there) {
    const m = here.get(key);
    const now = m?.command ?? null;
    const want = t.command;
    // Not named here, by a record that left some out: not known to be free.
    const unknown = !m && hereLeftOut;
    if (now === want && !unknown) {
      out.same += 1;
      continue;
    }
    const words = (c: string | null) => (c === null ? NOTHING : commandWords(c));
    const skip = (reason: SkipReason) => out.skipped.push({ key: visible(key), theirs: words(want), reason });
    if (!proposableKey(key)) skip("key-name");
    else if (unknown) skip("here-unknown");
    else if (now !== null && !bindableCommand(now)) skip("here-direct");
    else if (want !== null && !bindableCommand(want)) skip("theirs-direct");
    else if (want !== null && !recorded.has(want)) skip("not-recorded");
    else {
      out.changed.push({
        change: want === null ? { op: "unbind", key } : { op: "bind", key, command: want },
        key: visible(key),
        here: words(now),
        hereDoes: doesWords(m?.does),
        theirs: words(want),
        theirsDoes: doesWords(t.does),
        willDo: want === null ? "" : doesWords(recorded.get(want)),
        disagrees: t.disagrees,
      });
    }
  }
  for (const [key, m] of here) if (m.command !== null && !there.has(key)) out.onlyHere += 1;
  return out;
}

// ─── macros ──────────────────────────────────────────────────────────────────

/** One of their character macros this character does not have. */
export interface MacroCopy {
  name: string;
  /** The whole text, shown; the page must show it beside whatever adds it. */
  bodyShown: string;
  /** This character has a macro of this name with other text; adding makes a second one. */
  sameName: boolean;
  /** Why it cannot be added, or null. */
  problem: string | null;
  /** The `macro add`, or null when it cannot be added. */
  change: Change | null;
}

interface Macro {
  scope: string;
  name: string;
  body: string;
  complete: boolean;
}

function macros(report: unknown): Macro[] | null {
  const list = rec(report).macros;
  if (!Array.isArray(list)) return null;
  return list.map((item) => {
    const m = rec(item);
    const lines = arr(m.body_lines);
    return {
      scope: str(m.scope) ?? "",
      name: str(m.name) ?? "",
      body: lines.filter((l): l is string => typeof l === "string").join("\n"),
      complete: m.complete === true && lines.every((l) => typeof l === "string"),
    };
  });
}

/** Their character macros not held here (by name and text); null when either list is not synced. */
export function diffMacros(mine: unknown, theirs: unknown): MacroCopy[] | null {
  const here = macros(mine);
  const there = macros(theirs);
  if (here === null || there === null) return null;
  const held = new Set(here.map((m) => JSON.stringify([m.name, m.body])));
  const names = new Set(here.map((m) => m.name));
  const out: MacroCopy[] = [];
  for (const m of there) {
    if (m.scope !== "character") continue;
    const id = JSON.stringify([m.name, m.body]);
    if (held.has(id)) continue;
    held.add(id);
    const change: Change = { op: "macro add", scope: "character", name: m.name, body: m.body };
    const problem = m.complete ? changeProblem(change) : "their file ended inside this macro";
    out.push({
      name: visible(m.name),
      bodyShown: visibleLines(m.body),
      sameName: names.has(m.name),
      problem,
      change: problem === null ? change : null,
    });
  }
  return out;
}
