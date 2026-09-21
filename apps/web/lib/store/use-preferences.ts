"use client";

/**
 * Client-side preferences data layer (M9-05).
 *
 * The single hook the wizard (and the simulator) use to remember what the
 * player chose last time: the wizard's spec/level/habits, the click rate, and
 * the saved character roster. It owns one `WorkspaceDatabase` for its lifetime,
 * loads the preferences row and roster once, and exposes writes that re-read the
 * roster afterwards.
 *
 * Local-first (ADR-0006): everything lives in IndexedDB on this device, needs no
 * account, and imports no Supabase client. A missing preferences row is "no
 * preference yet", so clearing storage resets cleanly — the hook reports
 * `wizardDefaults: null` and an empty roster rather than failing.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import {
  createWorkspaceDatabase,
  getPreferences,
  listCharacters as storeListCharacters,
  removeCharacter as storeRemoveCharacter,
  saveCharacter as storeSaveCharacter,
  saveClickRate as storeSaveClickRate,
  saveWizardDefaults as storeSaveWizardDefaults,
  type CharacterRecord,
  type SaveCharacterInput,
  type WizardDefaults,
  type WorkspaceDatabase,
} from "@/lib/store";

export interface UsePreferencesResult {
  /** True once the initial load has finished (success or a clean empty state). */
  ready: boolean;
  /**
   * The last wizard spec/level/habits, `null` when nothing is stored yet, and
   * `undefined` while still loading. The wizard treats `undefined` as "keep the
   * built-in defaults until this arrives".
   */
  wizardDefaults: WizardDefaults | null | undefined;
  /** The last simulator click rate (ms per click), or `null` for the GSE default. */
  clickRateMs: number | null | undefined;
  /** The saved character roster, most-recently-saved first. */
  characters: CharacterRecord[];
  /** Persist the wizard spec/level/habits. Fire-and-forget from the UI. */
  saveWizardDefaults(defaults: WizardDefaults): void;
  /** Persist the simulator click rate. */
  saveClickRate(clickRateMs: number): void;
  /** Save (or refresh in place) a character and re-read the roster. */
  saveCharacter(input: SaveCharacterInput): Promise<CharacterRecord | undefined>;
  /** Remove a character and re-read the roster. */
  removeCharacter(id: string): Promise<void>;
}

/**
 * @param makeDb factory for the backing database. Defaults to the browser's
 * IndexedDB; tests inject a `fake-indexeddb`-backed database. Called once, when
 * the hook mounts. Sharing the default name with `useWorkspace` is intentional:
 * both point at the one local database.
 */
export function usePreferences(
  makeDb: () => WorkspaceDatabase = () => createWorkspaceDatabase(),
): UsePreferencesResult {
  const dbRef = useRef<WorkspaceDatabase | null>(null);
  const [ready, setReady] = useState(false);
  const [wizardDefaults, setWizardDefaults] = useState<WizardDefaults | null | undefined>(
    undefined,
  );
  const [clickRateMs, setClickRateMs] = useState<number | null | undefined>(undefined);
  const [characters, setCharacters] = useState<CharacterRecord[]>([]);

  const refreshRoster = useCallback(async () => {
    const db = dbRef.current;
    if (!db) return;
    setCharacters(await storeListCharacters(db));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const db = makeDb();
    dbRef.current = db;
    void (async () => {
      try {
        const prefs = await getPreferences(db);
        const roster = await storeListCharacters(db);
        if (cancelled) return;
        setWizardDefaults(prefs?.wizard ?? null);
        setClickRateMs(prefs?.clickRateMs ?? null);
        setCharacters(roster);
      } catch {
        // A read failure is treated as a clean empty state — the wizard still
        // opens with its built-in defaults; local storage is never load-bearing.
        if (!cancelled) {
          setWizardDefaults(null);
          setClickRateMs(null);
          setCharacters([]);
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // The database is opened once for the hook's lifetime; `makeDb` is
    // intentionally not a dependency so re-renders never reopen it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveWizardDefaults = useCallback((defaults: WizardDefaults) => {
    const db = dbRef.current;
    if (!db) return;
    setWizardDefaults(defaults);
    void storeSaveWizardDefaults(db, defaults);
  }, []);

  const saveClickRate = useCallback((next: number) => {
    const db = dbRef.current;
    if (!db) return;
    setClickRateMs(next);
    void storeSaveClickRate(db, next);
  }, []);

  const saveCharacter = useCallback(
    async (input: SaveCharacterInput) => {
      const db = dbRef.current;
      if (!db) return undefined;
      const saved = await storeSaveCharacter(db, input);
      await refreshRoster();
      return saved;
    },
    [refreshRoster],
  );

  const removeCharacter = useCallback(
    async (id: string) => {
      const db = dbRef.current;
      if (!db) return;
      await storeRemoveCharacter(db, id);
      await refreshRoster();
    },
    [refreshRoster],
  );

  return {
    ready,
    wizardDefaults,
    clickRateMs,
    characters,
    saveWizardDefaults,
    saveClickRate,
    saveCharacter,
    removeCharacter,
  };
}
