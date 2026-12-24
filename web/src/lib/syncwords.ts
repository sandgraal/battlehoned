/**
 * The words of every "not synced yet" empty state: what is missing, and the
 * commands that turn its scope on and send. One place, so no page words it
 * differently (M27-33, M31-08).
 */

import { BATTLEHONED, afterCommand } from "./command";

export type SyncScope = "reports" | "matches" | "gear_talents" | "crew";

/** Said once under the commands: only the first send ever, or --show, asks. */
export const FIRST_SEND =
  "battlehoned sync --show prints everything it would send and asks for a yes first. Plain battlehoned sync sends what your scopes allow right away, except the very first send, which always asks.";

/** What the download of the game's data is, said once, above the command for it. */
export const TABLES_WHAT =
  "This needs the game's data. An up-to-date app fetches it by itself once you have let it. With an older app, running this once downloads it, once per game version, from wago.tools (no personal data is sent).";

/** The report kinds a sync builds only from game tables already downloaded (`--cached-only`). */
const NEEDS_TABLES: ReadonlySet<string> = new Set(["char twink"]);

/** Whether a sync leaves this report out until `battlehoned char upgrades` has run once. */
export function needsTables(kind: string): boolean {
  return NEEDS_TABLES.has(kind);
}

/** The `--character` value: the folder the page knows, or the placeholder NAME. */
export function characterArg(character: string | null | undefined): string {
  const c = character?.trim();
  return c ? c : "NAME";
}

/** `battlehoned sync scopes --character NAME --on <scope>`, as words. */
export function scopeWords(scope: SyncScope, character: string | null | undefined): string[] {
  return [...BATTLEHONED, "sync", "scopes", "--character", characterArg(character), "--on", scope];
}

/** `battlehoned sync --show`, as words: always prints the packet and asks. */
export function sendWords(): string[] {
  return [...BATTLEHONED, "sync", "--show"];
}

/** `battlehoned char upgrades --character <folder>`, as words: it downloads the game's data it needs. */
export function tablesWords(character: string | null | undefined): string[] {
  return [...BATTLEHONED, "char", "upgrades", "--character", characterArg(character)];
}

/** What each command's report holds, as a player would name it (M31-08). */
const WHAT: Record<string, string> = {
  "binds coach": "the coach's advice for this character",
  "binds list": "this character's keys",
  "char advise": "the text for an assistant",
  "char binds": "this character's keys",
  "char gear": "this character's gear",
  "char history": "this character's history",
  "char kept": "the list of characters only your backups hold",
  "char pvp": "your PvP record",
  "char sim-export": "this character's WoWSims text",
  "char simc": "this character's SimulationCraft text",
  "char spells": "this character's spells",
  "char twink": "gear suggestions for this character",
  doctor: "the setup check",
  "live recap": "the combat log's recap of your latest match",
  "log practice": "your practice fights",
  "log practice-trends": "your practice figures",
  "looks list": "your saved looks",
  "macros check": "the check of this character's macros",
  "macros list": "this character's macros",
  "market history": "your auction prices",
  "mcp log": "what Claude Code asked for",
  "snap list": "your list of backups",
  "state plan": "your settings check",
  sync: "the list of files",
  "talents char": "this character's talents",
  "talents list": "your saved talent plans",
};

/** What a command (`[...BATTLEHONED, "char", "gear"]`, or `"char gear"`) reports, in a player's words. */
export function whatOf(command: string | readonly string[]): string {
  const words = typeof command === "string" ? command.split(" ") : command;
  return WHAT[(afterCommand(words) ?? words).slice(0, 2).join(" ")] ?? "this";
}

/**
 * What the site knows of the player's computer: none has sent, one sends, or
 * it cannot be told (signed out, or the read failed).
 */
export type Computer = "none" | "sends" | "unknown";

/**
 * The one sentence of an empty state: what has not arrived, and the one thing
 * that most likely brings it. It never says the player has none of it: the
 * site only knows it was not sent. It says when something arrives only where
 * the state of the computer is known.
 */
export function notSent(what: string, scope: SyncScope = "reports", computer: Computer = "unknown", addon = false): string {
  const missing = `Your computer has not sent ${what} yet`;
  if (computer === "unknown") return `${missing}.`;
  if (computer === "none") {
    const when = {
      reports: "it does after you play, log out and close the game",
      gear_talents: "it does after you play, log out and close the game",
      matches: "with the app running, it does while you play",
      crew: "turn your crew book on first, under \"In a terminal\"",
    }[scope];
    return `${missing}: ${when}.`;
  }
  if (scope === "crew") return `${missing}, and setting up does not turn the crew book on: turn it on under "In a terminal".`;
  const next = addon ? "after you next play with the Battlehoned addon on" : "after you next play";
  const when = scope === "matches" ? "while you play with the app running" : `${next}, log out and close the game`;
  const chosen = what.includes("this character") ? "this character is one you chose to send" : "you chose to send it";
  return `${missing}: that happens ${when}, if ${chosen}.`;
}

/** Said where a report's time would be, when none has arrived. */
export const NOT_SENT_YET = "Not sent yet";

/** Said where something arrived that this page cannot read, after what it was. */
export const UNREADABLE = "Update Battlehoned on your computer, and it shows again after the next send.";

/** `battlehoned addon install lab`, as words: setup does it, this is by hand. */
export function addonWords(): string[] {
  return [...BATTLEHONED, "addon", "install", "lab"];
}

/** The commands whose report is built from what the lab-addon recorded. */
const NEEDS_ADDON: ReadonlySet<string> = new Set([
  "binds coach",
  "char advise",
  "char gear",
  "char history",
  "char kept",
  "char model",
  "char sim-export",
  "char simc",
  "char spells",
  "char twink",
  "char upgrades",
  "talents char",
]);

/** Whether a command (`[...BATTLEHONED, "char", "gear"]`, or `"char gear"`) reads the lab-addon's record. */
export function needsAddon(command: string | readonly string[]): boolean {
  const words = typeof command === "string" ? command.split(" ") : command;
  return NEEDS_ADDON.has((afterCommand(words) ?? words).slice(0, 2).join(" "));
}
