/**
 * The header's sections: `wowlab ui`'s six (Characters, Keybinds, Addons,
 * Backups, Live, Advanced), each with its own row of tabs, and the site's
 * pages under them (M27-02). Every page a later ticket fills is already
 * listed here, so a ticket adds its page and no line in this file.
 */

export interface Tab {
  href: string;
  label: string;
}

export interface Section {
  key: "characters" | "keybinds" | "addons" | "backups" | "live" | "advanced";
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
 * out, with a database), the pages about one character are left out and
 * Keybinds leads to the roster.
 */
export function sections(path: string, state: ShellState): Section[] {
  const id = currentCharacter(path, state);
  const of = (page: string, label: string): Tab[] => (id ? [{ href: `/c/${id}${page}`, label }] : []);
  const keys = id ? `/c/${id}/keybinds` : "/characters";
  return [
    {
      key: "characters",
      label: "Characters",
      href: "/characters",
      tabs: [
        { href: "/characters", label: "My characters" },
        ...of("", "Character"),
        { href: "/me", label: "Matches" },
        ...of("/opponents", "Opponents"),
        ...of("/readiness", "Readiness"),
        ...of("/talents", "Talents"),
        ...of("/model", "3D model"),
        ...of("/looks", "Looks"),
        ...of("/practice", "Practice"),
        { href: "/lookup", label: "Look up" },
        { href: "/lookup/items", label: "Items" },
        { href: "/economy", label: "Economy" },
        { href: "/crew", label: "Crew" },
      ],
    },
    { key: "keybinds", label: "Keybinds", href: keys, tabs: [] },
    {
      key: "addons",
      label: "Addons",
      href: "/addons",
      tabs: [
        { href: "/addons", label: "Installed" },
        { href: "/addons/share", label: "Share strings" },
        { href: "/addons/merge", label: "Merge settings" },
      ],
    },
    {
      key: "backups",
      label: "Backups",
      href: "/backups",
      tabs: [{ href: "/backups", label: "Snapshots" }, ...of("/state", "Desired state")],
    },
    { key: "live", label: "Live", href: "/live", tabs: [] },
    {
      key: "advanced",
      label: "Advanced",
      href: "/sync",
      tabs: [
        { href: "/sync", label: "Sync and setup" },
        { href: "/commands", label: "Commands" },
        { href: "/explorer", label: "Explorer" },
        { href: "/privacy", label: "Privacy" },
      ],
    },
  ];
}

/** The section a path is in, or null (the home page, a shared recap). */
export function sectionOf(path: string): Section["key"] | null {
  if (/^\/c\/[^/]+\/keybinds(\/|$)/.test(path)) return "keybinds";
  if (/^\/c\/[^/]+\/state(\/|$)/.test(path)) return "backups";
  const first = path.split("/")[1] ?? "";
  if (["c", "characters", "me", "lookup", "economy", "crew"].includes(first)) return "characters";
  if (first === "addons" || first === "backups" || first === "live") return first;
  if (["sync", "commands", "explorer", "privacy"].includes(first)) return "advanced";
  return null;
}

/** The same page for another character; its character page from anywhere else. */
export function switchCharacter(path: string, id: string): string {
  return characterOf(path) ? path.replace(/^\/c\/[^/]+/, `/c/${id}`) : `/c/${id}`;
}
