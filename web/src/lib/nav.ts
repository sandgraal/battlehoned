/**
 * The header's menu (M30-13): Characters & gear, Keybinds & macros,
 * Backups, Matches, then one "More" entry that holds every other page. The
 * first four have their own row of tabs where they have more than one page.
 * No page is removed: what is not one of the first four sits under More, in
 * groups. Every page a later ticket fills is already listed here, so a ticket
 * adds its page and no line in this file.
 */

import { SETTINGS_CHECK } from "./settingsCheck";
import { SHOW_ECONOMY } from "./features";

export interface Tab {
  href: string;
  label: string;
  /** Under More: the group of pages it belongs to; the tabs of a page there are its group. */
  group?: string;
}

export interface Section {
  key: "characters" | "keybinds" | "backups" | "matches" | "more";
  label: string;
  /** Where the header's link goes. */
  href: string;
  tabs: Tab[];
}

/** What the header knows of the visitor. */
export interface ShellCharacter {
  id: string;
  label: string;
}

export interface ShellState {
  signedIn: boolean;
  characters: ShellCharacter[];
}

export const SIGNED_OUT: ShellState = { signedIn: false, characters: [] };

/** The character id a path is about: `/c/<id>/…`. */
export function characterOf(path: string): string | null {
  return /^\/c\/([^/]+)/.exec(path)?.[1] ?? null;
}

/** The character the header's character pages show: the path's, else the player's first. */
export function currentCharacter(path: string, state: ShellState): string | null {
  return characterOf(path) ?? state.characters[0]?.id ?? null;
}

/**
 * The sections for a path and a visitor. With no character to show (signed
 * out, with a database), the pages about one character are left out, and the
 * links that need one go to the sign-in page.
 */
export function sections(path: string, state: ShellState): Section[] {
  const id = currentCharacter(path, state);
  const of = (page: string, label: string, group?: string): Tab[] =>
    id ? [{ href: `/c/${id}${page}`, label, ...(group ? { group } : {}) }] : [];
  const more = (group: string, tabs: [string, string][]): Tab[] => tabs.map(([href, label]) => ({ href, label, group }));
  return [
    {
      key: "characters",
      label: "Characters & gear",
      href: "/characters",
      tabs: [
        { href: "/characters", label: "My characters" },
        ...of("", "Gear"),
        ...of("/readiness", "Readiness"),
        ...of("/talents", "Talents"),
        ...of("/simc", "SimulationCraft"),
      ],
    },
    {
      key: "keybinds",
      label: "Keybinds & macros",
      href: id ? `/c/${id}/keybinds` : "/keybinds",
      tabs: [],
    },
    {
      key: "backups",
      label: "Backups",
      href: "/backups",
      tabs: [{ href: "/backups", label: "Your backups" }, ...of("/state", SETTINGS_CHECK)],
    },
    {
      key: "matches",
      label: "Matches",
      href: id ? `/c/${id}/matches` : "/matches",
      tabs: [
        { href: id ? `/c/${id}/matches` : "/matches", label: "Matches" },
        ...of("/matches/last", "Last battleground"),
        ...of("/opponents", "Season & opponents"),
        ...of("/timeline", "Timeline"),
      ],
    },
    {
      key: "more",
      label: "More",
      href: "/sync",
      tabs: [
        ...more("Addons", [
          ["/addons", "Installed"],
          ["/addons/share", "Share strings"],
          ["/addons/merge", "Merge settings"],
        ]),
        ...of("/looks", "Looks", "Other tools"),
        ...of("/practice", "Practice", "Other tools"),
        ...more("Other tools", [["/crew", "Crew"], ["/live", "Live"]]),
        ...(SHOW_ECONOMY ? more("Other tools", [["/economy", "Economy"]]) : []),
        ...more("Setup and help", [
          ["/sync", "Sync and setup"],
          ["/commands", "Commands"],
          ["/explorer", "Explorer"],
          ["/privacy", "Privacy"],
        ]),
      ],
    },
  ];
}

/** The section a path is in, or null (the home page, a shared recap). */
export function sectionOf(path: string): Section["key"] | null {
  const character = /^\/c\/[^/]+\/([^/]+)/.exec(path)?.[1];
  if (character) {
    if (character === "keybinds") return "keybinds";
    if (character === "state") return "backups";
    if (["matches", "opponents", "timeline"].includes(character)) return "matches";
    if (["looks", "practice"].includes(character)) return "more";
    return "characters";
  }
  const first = path.split("/")[1] ?? "";
  if (first === "keybinds") return "keybinds";
  if (first === "matches") return "matches";
  if (["c", "characters", "me"].includes(first)) return "characters";
  if (first === "backups") return "backups";
  if (["addons", "live", "crew", "economy", "sync", "commands", "explorer", "privacy"].includes(first)) return "more";
  return null;
}

/** The same page for another character; its character page from anywhere else. */
export function switchCharacter(path: string, id: string): string {
  return characterOf(path) ? path.replace(/^\/c\/[^/]+/, `/c/${id}`) : `/c/${id}`;
}
