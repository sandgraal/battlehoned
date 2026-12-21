"use client";

/**
 * Client-side data layer for the plain macro builder (M12-01, ADR-0016).
 *
 * The builder UI talks to storage only through this hook: it owns one
 * `MacroDatabase` for its lifetime and exposes create / edit / delete / list
 * over plain macros, re-reading the list after each change. Components never
 * open a Dexie table themselves.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { CURRENT_GAME_VERSION } from "@gse/wow-data";

import { createMacroDatabase, type MacroDatabase } from "./db";
import {
  createMacro as storeCreateMacro,
  deleteMacro as storeDeleteMacro,
  editMacro as storeEditMacro,
  listMacros as storeListMacros,
  type CreateMacroInput,
  type EditMacroInput,
} from "./store";
import type { PlainMacro } from "./types";

export type MacrosStatus = "loading" | "ready" | "error";

export interface UseMacrosResult {
  status: MacrosStatus;
  error: string | null;
  macros: PlainMacro[];
  gameVersion: string;
  create(input: CreateMacroInput): Promise<PlainMacro | undefined>;
  edit(id: string, changes: EditMacroInput): Promise<PlainMacro | undefined>;
  remove(id: string): Promise<void>;
}

/**
 * @param makeDb factory for the backing database. Defaults to the browser's
 *   IndexedDB; tests inject a `fake-indexeddb`-backed one. The database is
 *   opened once for the hook's lifetime, inside the mount effect.
 */
export function useMacros(
  makeDb: () => MacroDatabase = () => createMacroDatabase(),
): UseMacrosResult {
  const dbRef = useRef<MacroDatabase | null>(null);
  const [status, setStatus] = useState<MacrosStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [macros, setMacros] = useState<PlainMacro[]>([]);

  const refresh = useCallback(async () => {
    const db = dbRef.current;
    if (!db) return;
    setMacros(await storeListMacros(db));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const db = makeDb();
    dbRef.current = db;
    void (async () => {
      try {
        const list = await storeListMacros(db);
        if (cancelled) return;
        setMacros(list);
        setStatus("ready");
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Could not open your macros.");
          setStatus("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // The database is created once for the hook's lifetime; `makeDb` is
    // intentionally not a dependency so re-renders never reopen it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  const create = useCallback(
    async (input: CreateMacroInput) => {
      const db = dbRef.current;
      if (!db) return undefined;
      const macro = await storeCreateMacro(db, input);
      await refresh();
      return macro;
    },
    [refresh],
  );

  const edit = useCallback(
    async (id: string, changes: EditMacroInput) => {
      const db = dbRef.current;
      if (!db) return undefined;
      const macro = await storeEditMacro(db, id, changes);
      await refresh();
      return macro;
    },
    [refresh],
  );

  const remove = useCallback(
    async (id: string) => {
      const db = dbRef.current;
      if (!db) return;
      await storeDeleteMacro(db, id);
      await refresh();
    },
    [refresh],
  );

  return { status, error, macros, gameVersion: CURRENT_GAME_VERSION, create, edit, remove };
}
