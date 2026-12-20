"use client";

/**
 * The block editor's state (M2-03).
 *
 * Holds one working `Sequence` model, the active version key, and the derived
 * `@gse/core` validation report. Every mutation goes through the pure helpers in
 * `sequence-model.ts`, so the sparse integer-keyed `Versions` map and the
 * integer-keyed Loop/If children are preserved and no unknown key is dropped.
 *
 * Saving never mutates a stored revision: it calls `save`, which writes a new
 * immutable revision (`saveRevision`, source `editor`). The old revision is left
 * exactly as it was — history and the AI feedback loop depend on it.
 *
 * `load` / `save` are injected so the hook is testable without IndexedDB and so
 * the persistence rules stay in `@/lib/store`; the `/workspace` shell wires them
 * to `useWorkspace`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { GseBlock, Sequence, Version } from "@gse/core";

import { buildEditorReport, type EditorReport } from "./editor-report";
import {
  addVersion as addVersionToSeq,
  clearRoute,
  getRoute,
  getVersion,
  getVersionActions,
  listVersionKeys,
  newSequenceBody,
  patchVersion,
  removeVersion as removeVersionFromSeq,
  type RoutingContext,
  setRoute,
  setVersionActions,
} from "./sequence-model";

export type EditorStatus = "loading" | "ready" | "error";
export type SaveStatus = "idle" | "saving" | "saved" | "error";

export interface UseBlockEditorOptions {
  /** The creation's name — used to seed a first version when there is no revision yet. */
  name: string;
  /** Load the latest revision body, or `null` when the creation has no revision. */
  load: () => Promise<Sequence | null>;
  /** Persist the working body as a new immutable revision. */
  save: (body: Sequence) => Promise<void>;
}

export interface UseBlockEditorResult {
  status: EditorStatus;
  error: string | null;
  /** The working sequence model. */
  body: Sequence;
  /** Version keys, ascending (the integer routing keys behind the tabs). */
  versionKeys: number[];
  /** The active version's integer key. */
  activeVersionKey: number;
  /** The active version, or `undefined` before load. */
  activeVersion: Version | undefined;
  /** The active version's blocks. */
  activeActions: GseBlock[];
  /** The live `@gse/core` validation + step-count report. */
  report: EditorReport;
  /** `true` once the body has diverged from the last saved state. */
  dirty: boolean;
  saveStatus: SaveStatus;
  saveError: string | null;
  selectVersion(key: number): void;
  addVersion(): void;
  removeVersion(key: number): void;
  patchActiveVersion(patch: Partial<Version>): void;
  setActiveActions(actions: GseBlock[]): void;
  /** The version a play context routes to, or `undefined` when unset. */
  routeFor(context: RoutingContext): number | undefined;
  /** Route a context to a version, or clear it when `versionKey` is `undefined`. */
  routeContext(context: RoutingContext, versionKey: number | undefined): void;
  saveRevision(): Promise<void>;
}

const EMPTY_BODY: Sequence = { MetaData: {}, Versions: {} };

export function useBlockEditor(options: UseBlockEditorOptions): UseBlockEditorResult {
  const { name, load, save } = options;
  const [status, setStatus] = useState<EditorStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [body, setBody] = useState<Sequence>(EMPTY_BODY);
  const [activeVersionKey, setActiveVersionKey] = useState<number>(1);
  const [dirty, setDirty] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

  // `load` is captured once; the editor opens one creation for its lifetime.
  const loadRef = useRef(load);
  const nameRef = useRef(name);

  useEffect(() => {
    // `status` already starts at "loading"; the effect only moves it forward
    // from inside the async callback, never synchronously in the effect body.
    let cancelled = false;
    void (async () => {
      try {
        const loaded = await loadRef.current();
        if (cancelled) return;
        const next = loaded ?? newSequenceBody(nameRef.current);
        setBody(next);
        const keys = listVersionKeys(next);
        setActiveVersionKey(keys[0] ?? 1);
        setDirty(false);
        setStatus("ready");
      } catch (cause) {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : "Could not open this sequence.");
        setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const report = useMemo(() => buildEditorReport(body), [body]);
  const versionKeys = useMemo(() => listVersionKeys(body), [body]);
  const activeVersion = useMemo(() => getVersion(body, activeVersionKey), [body, activeVersionKey]);
  const activeActions = useMemo(
    () => getVersionActions(body, activeVersionKey),
    [body, activeVersionKey],
  );

  const mutate = useCallback((next: Sequence) => {
    setBody(next);
    setDirty(true);
    setSaveStatus("idle");
  }, []);

  const selectVersion = useCallback((key: number) => {
    setActiveVersionKey(key);
  }, []);

  const addVersion = useCallback(() => {
    setBody((current) => {
      const { seq, key } = addVersionToSeq(current);
      setActiveVersionKey(key);
      return seq;
    });
    setDirty(true);
    setSaveStatus("idle");
  }, []);

  const removeVersion = useCallback((key: number) => {
    setBody((current) => {
      const next = removeVersionFromSeq(current, key);
      if (next === current) return current;
      setActiveVersionKey((active) => {
        if (active !== key) return active;
        return listVersionKeys(next)[0] ?? 1;
      });
      return next;
    });
    setDirty(true);
    setSaveStatus("idle");
  }, []);

  const patchActiveVersion = useCallback(
    (patch: Partial<Version>) => {
      mutate(patchVersion(body, activeVersionKey, patch));
    },
    [body, activeVersionKey, mutate],
  );

  const setActiveActions = useCallback(
    (actions: GseBlock[]) => {
      mutate(setVersionActions(body, activeVersionKey, actions));
    },
    [body, activeVersionKey, mutate],
  );

  const routeFor = useCallback((context: RoutingContext) => getRoute(body, context), [body]);

  const routeContext = useCallback(
    (context: RoutingContext, versionKey: number | undefined) => {
      const next =
        versionKey === undefined ? clearRoute(body, context) : setRoute(body, context, versionKey);
      if (next !== body) mutate(next);
    },
    [body, mutate],
  );

  const saveRevision = useCallback(async () => {
    setSaveStatus("saving");
    setSaveError(null);
    try {
      await save(body);
      setSaveStatus("saved");
      setDirty(false);
    } catch (cause) {
      setSaveStatus("error");
      setSaveError(cause instanceof Error ? cause.message : "Could not save this revision.");
    }
  }, [body, save]);

  return {
    status,
    error,
    body,
    versionKeys,
    activeVersionKey,
    activeVersion,
    activeActions,
    report,
    dirty,
    saveStatus,
    saveError,
    selectVersion,
    addVersion,
    removeVersion,
    patchActiveVersion,
    setActiveActions,
    routeFor,
    routeContext,
    saveRevision,
  };
}
