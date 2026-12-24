/**
 * What the player's own synced data holds, as one list the search page filters
 * in the browser (M28-08): their characters and what they wear, addons,
 * backups and saved profiles, plus the site's pages and battlehoned's commands.
 * Read under the player's own session; signed out, only pages and commands.
 */

import "server-only";

import { getBackupExtras } from "@/app/backups/data";
import cli from "@/generated/cli.json";

import { flavorView } from "./addons";
import { getAddons } from "./addons-data";
import { attempt, banner, paperdoll } from "./character";
import { collectReports, demoCharacter, demoRoster, isDemo } from "./characters";
import { dataSource } from "./data";
import { sections, SIGNED_OUT, type ShellCharacter } from "./nav";
import { playerRows } from "./player";
import { backupsView, whenShown } from "./practice";
import { getPlayerPractice } from "./practice-reports";
import { visible } from "./safetext";
import type { SearchEntry } from "./searchmatch";

type Reports = ReturnType<typeof collectReports>["reports"];

/** Each character's id and reports: the demo's, or the signed-in player's gear rows by character. */
async function characters(): Promise<{ id: string; label: string | null; reports: Reports }[]> {
  if (isDemo()) {
    return demoRoster().flatMap((c) => {
      const got = demoCharacter(c.id);
      return got.kind === "ok" ? [{ id: c.id, label: c.label, reports: got.reports }] : [];
    });
  }
  const got = await playerRows(["char gear"]);
  if (got.kind !== "ok") return [];
  const by = new Map<string, unknown[]>();
  for (const row of got.rows) {
    const id = (row as { character_id?: unknown } | null)?.character_id;
    if (typeof id === "string") by.set(id, [...(by.get(id) ?? []), row]);
  }
  return [...by].map(([id, rows]) => ({ id, label: null, reports: collectReports(rows).reports }));
}

async function characterEntries(): Promise<{ entries: SearchEntry[]; roster: ShellCharacter[] }> {
  const entries: SearchEntry[] = [];
  const roster: ShellCharacter[] = [];
  for (const c of await characters()) {
    const gear = c.reports["char gear"]?.body;
    const shown = gear ? attempt(() => ({ head: banner(gear), doll: paperdoll(gear) })) : null;
    const head = shown?.ok ? shown.value.head : null;
    const name = head?.name ?? c.label ?? "Character";
    roster.push({ id: c.id, label: name });
    entries.push({
      group: "Characters",
      title: c.label ?? name,
      sub: [head?.level ? `Level ${head.level}` : null, head?.race, head?.className, name].filter(Boolean).join(" · "),
      href: `/c/${c.id}`,
    });
    if (!shown?.ok) continue;
    const { left, right, bottom } = shown.value.doll;
    for (const slot of [...left, ...right, ...bottom]) {
      if (slot.empty || !slot.name) continue;
      entries.push({
        group: "Gear you wear",
        title: slot.name,
        sub: `${slot.slotName} on ${name}${slot.itemLevel ? ` · item level ${slot.itemLevel}` : ""}`,
        href: `/c/${c.id}`,
      });
    }
  }
  return { entries, roster };
}

/** A game version's folder as words, so a result never shows the folder's own name. */
function gameName(folder: string): string {
  const words = folder.replace(/_+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

async function addonEntries(): Promise<SearchEntry[]> {
  const got = await getAddons(dataSource().mode);
  if (got.kind !== "ok") return [];
  return got.flavors.flatMap((f) => {
    const view = flavorView(f);
    return (view.rows ?? []).map((row) => ({
      group: "Addons" as const,
      title: row.name,
      // The game version is named only where there is more than one to tell apart.
      sub: [row.title, row.version, got.flavors.length > 1 ? gameName(view.flavor) : null].filter(Boolean).join(" · "),
      href: `/addons?${new URLSearchParams({ folder: view.flavor, addon: row.name }).toString()}`,
    }));
  });
}

async function backupEntries(): Promise<SearchEntry[]> {
  const got = await getPlayerPractice();
  if (got.kind !== "ok") return [];
  const snap = got.reports["snap list"];
  const view = snap ? attempt(() => backupsView(snap.body, null)) : null;
  const extras = await getBackupExtras();
  return [
    ...(view?.ok ? view.value.snapshots : []).map((s) => ({
      group: "Backups" as const,
      title: s.label || `Backup of ${whenShown(s.created)}`,
      sub: `${whenShown(s.created)} · ${gameName(s.flavor)} · ${s.files}`,
      href: "/backups",
    })),
    ...(extras.profiles?.profiles ?? []).map((p) => ({
      group: "Saved profiles" as const,
      title: visible(p.name),
      sub: visible(p.presets.join(", ")),
      href: "/backups",
    })),
  ];
}

function pageEntries(roster: ShellCharacter[]): SearchEntry[] {
  const state = roster.length ? { signedIn: true, characters: roster } : SIGNED_OUT;
  return sections("/", state).flatMap((s) =>
    [...(s.tabs.length ? s.tabs : [{ href: s.href, label: s.label }])].map((t) => ({
      group: "Pages" as const,
      title: t.label,
      sub: s.label,
      href: t.href,
    })),
  );
}

function commandEntries(): SearchEntry[] {
  return cli.commands.map((c) => ({
    group: "Commands" as const,
    title: `battlehoned ${c.command}`,
    sub: c.help[0]?.split(". ")[0] ?? "",
    href: `/commands/${c.command.split(" ").map(encodeURIComponent).join("/")}`,
  }));
}

/** A source that cannot be read leaves its group out; the search still works. */
async function safely<T>(read: () => Promise<T>, without: T): Promise<T> {
  try {
    return await read();
  } catch {
    return without;
  }
}

export async function searchIndex(): Promise<SearchEntry[]> {
  const [own, addons, backups] = await Promise.all([
    safely(characterEntries, { entries: [], roster: [] }),
    safely(addonEntries, []),
    safely(backupEntries, []),
  ]);
  return [...own.entries, ...addons, ...backups, ...pageEntries(own.roster), ...commandEntries()];
}
