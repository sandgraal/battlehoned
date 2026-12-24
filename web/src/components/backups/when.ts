"use client";

import { useSyncExternalStore } from "react";

import { formatDate, formatLocalDate } from "@/lib/format";

import { backupLabel } from "./changeNames";

const never = () => () => {};

/** What a backup is called (its label in a player's words, else its date), and the date shown with it. */
export interface BackupName {
  name: string;
  date: string;
}

/**
 * The names of a list of backups, in the reader's own time once the page runs,
 * UTC before. Backups that would be called the same get the seconds too.
 */
export function useBackupNames(backups: readonly { label: string; created: string | null }[]): BackupName[] {
  const local = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const named = (label: string, created: string | null, seconds: boolean): BackupName => {
    const shown = (iso: string) => (local ? formatLocalDate(iso, undefined, seconds) : formatDate(iso, seconds));
    const date = created === null ? "an unknown date" : shown(created);
    return { name: backupLabel(label) || `Backup of ${date}`, date };
  };
  const times = new Map<string, number>();
  for (const b of backups) {
    const { name } = named(b.label, b.created, false);
    times.set(name, (times.get(name) ?? 0) + 1);
  }
  return backups.map((b) => {
    const short = named(b.label, b.created, false);
    return (times.get(short.name) ?? 0) > 1 ? named(b.label, b.created, true) : short;
  });
}
