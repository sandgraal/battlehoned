"use client";

/**
 * The AIO rotation wizard — the modal flow (M4-01).
 *
 * Collect the inputs (class, spec, level, content type, play habits), run the
 * deterministic generator (M4-02, `@gse/rotations` via `buildWizardBundle`),
 * preview the bundle, and save `bundle.sequence` as a new immutable revision.
 * The generator is not reimplemented here; this component only drives it and
 * renders what it returns.
 *
 * Three hard requirements from the ticket shape the render:
 *  - a STANDING honesty disclosure that never depends on the chosen habits
 *    (M4-02's guide honesty text drops out when cooldowns are off, so the modal
 *    carries the disclosure itself);
 *  - the compiled STEP COUNT, per-block lengths and dropped "unlocks at level N"
 *    lines, so a macro that would fail in game with an unreadable Lua error is
 *    visible before it is saved;
 *  - an honest no-bundle path for a spec without a template or a character below
 *    the template's floor — never a broken or empty macro.
 *
 * The level is chosen with a SLIDER (M4-05): as the player scrubs it, a live
 * "grows with you" timeline shows which abilities are in the rotation now and
 * which are dormant until a later level — the unlock levels come from
 * `@gse/wow-data` via the template, never from Blizzard, and the copy never
 * implies the sequence reacts to the fight (a dormant line is a `/cast <id>`
 * the secure button skips until the spell is learned).
 *
 * Deeper import (M7-04): when a character is imported, its active talent
 * loadout's spell ids widen the known-spell set, so the timeline's talent rows
 * and the generated bundle's validation context reflect *this* character, not
 * just the spec baseline. The ids are a CONVENIENCE (ADR-0007) — names still
 * resolve from `@gse/wow-data`, falling back to the bare id; a talent only
 * changes which `/cast` lines are in range, never anything read mid-fight.
 *
 * The validator-gate / step-budget UI (M4-03) and the version routing matrix
 * (M4-04) are the neighbouring wizard tickets; their seams are left intact.
 */
import { useCallback, useEffect, useId, useMemo, useState } from "react";

import type { Finding } from "@gse/core";
import { specDisplayName } from "@gse/wow-data";

import {
  buildWizardBundle,
  type ResolverFactory,
  type WizardHabits,
  type WizardInputs,
  type WizardOutcome,
} from "@/lib/wizard/build-bundle";
import {
  type CharacterPrefill,
  type ImportCharacter,
  IMPORT_REGIONS,
  importCharacterFromBlizzard,
} from "@/lib/wizard/import-character";
import type { CharacterRecord, SaveCharacterInput, WizardDefaults } from "@/lib/store";
import {
  CLASSES,
  coveredSpecNames,
  hasTemplate,
  MAX_LEVEL,
  MIN_LEVEL,
  specsOf,
} from "@/lib/wizard/options";
import { loadoutTalentSet } from "@/lib/wizard/character-loadout";
import {
  type TimelineRow,
  type WizardTimeline,
  type WizardTimelineOptions,
  wizardTimeline,
} from "@/lib/wizard/timeline";

import type { BlizzardRegion } from "@gse/wow-data/blizzard";

/** GSE cannot read combat state — this line stands regardless of the chosen habits. */
const HONESTY_DISCLOSURE =
  "GSE cannot read the fight. It knows nothing about your buffs, cooldowns, resources, health or how many enemies are near. A GSE “priority” is a fixed order — statistical weighting compiled out of combat — not decision logic. Each key press advances the sequence one step no matter what is happening.";

const MACRO_TEXT_LIMIT = 255;
const MACRO_STEP_LIMIT = 255;
const AOE_VERSION_KEY = "2";

export interface WizardSaveInput {
  name: string;
  outcome: Extract<WizardOutcome, { status: "ready" }>;
}

export interface WizardModalProps {
  open: boolean;
  onClose(): void;
  /** Save the previewed bundle as a new revision. The parent wires it to the store. */
  onSave(input: WizardSaveInput): Promise<void>;
  /** Test seam: replace the generator (and its resolver). Defaults to the real one. */
  buildBundle?: (inputs: WizardInputs, makeResolver?: ResolverFactory) => WizardOutcome;
  /**
   * Test seam: replace the character-import call. Defaults to the browser
   * caller that POSTs to `/api/character/import` (the secret stays server-side,
   * ADR-0007). Tests inject a replay-backed function so no live call is made.
   */
  importCharacter?: ImportCharacter;
  /** Test seam: replace the level-timeline lookup. Defaults to the real `@gse/wow-data`-backed one. */
  timeline?: (specId: number, options?: WizardTimelineOptions) => WizardTimeline;
  /**
   * The last spec/level/habits to restore on open (M9-05). `null` means nothing
   * is stored yet (keep the built-in defaults); `undefined` means the store is
   * still loading — the modal keeps its defaults until real values arrive, then
   * seeds the form once. Local-first (ADR-0006); no account.
   */
  wizardDefaults?: WizardDefaults | null;
  /**
   * Persist the current spec/level/habits (M9-05). Called after the restore has
   * been applied, whenever the player changes a field, so the next open resumes
   * where they left off. Absent in tests that do not exercise persistence.
   */
  onWizardDefaultsChange?(defaults: WizardDefaults): void;
  /** The saved character roster to offer, most-recently-saved first (M9-05). */
  savedCharacters?: readonly CharacterRecord[];
  /** Save (or refresh) the just-imported character to the local roster (M9-05). */
  onSaveCharacter?(input: SaveCharacterInput): void | Promise<unknown>;
  /** Remove a character from the local roster (M9-05). */
  onRemoveCharacter?(id: string): void | Promise<void>;
}

const DEFAULT_CLASS_ID = 2; // Paladin
const DEFAULT_SPEC_ID = 70; // Retribution — a shipped template
const DEFAULT_LEVEL = 70;

const DEFAULT_HABITS: WizardHabits = {
  cooldowns: true,
  aoe: false,
  pet: false,
  autoTarget: false,
};

function routeLabel(versionKey: string): string {
  return versionKey === AOE_VERSION_KEY ? "AoE" : "Single Target";
}

function defaultName(specId: number, level: number): string {
  return `AIO ${specDisplayName(specId) ?? `Spec ${specId}`} ${level}`;
}

/** "a, b and c" — for the honest list of specs a template ships for. */
function formatList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * The right-hand label for a talent timeline row. When a character is imported
 * (M7-04), the row says whether this character has the talent; otherwise it
 * keeps the spec-baseline wording. Never a combat-state claim — a talent just
 * changes which `/cast` lines are in range for this character.
 */
function talentLabel(row: TimelineRow): string {
  if (row.granted) return "granted by the spec";
  if (row.taken === true) return "on your talent loadout — in your rotation";
  if (row.taken === false) return "not on your loadout — take it and it joins the rotation";
  return "talent — in the rotation once you learn it";
}

export function WizardModal({
  open,
  onClose,
  onSave,
  buildBundle = buildWizardBundle,
  importCharacter = importCharacterFromBlizzard,
  timeline = wizardTimeline,
  wizardDefaults,
  onWizardDefaultsChange,
  savedCharacters,
  onSaveCharacter,
  onRemoveCharacter,
}: WizardModalProps) {
  const titleId = useId();
  const classSelectId = useId();
  const specSelectId = useId();
  const levelId = useId();
  const levelSliderId = useId();
  const nameId = useId();
  const importRegionId = useId();
  const importRealmId = useId();
  const importNameId = useId();

  const [classId, setClassId] = useState(DEFAULT_CLASS_ID);
  const [specId, setSpecId] = useState(DEFAULT_SPEC_ID);
  const [level, setLevel] = useState(DEFAULT_LEVEL);
  const [habits, setHabits] = useState<WizardHabits>(DEFAULT_HABITS);
  const [outcome, setOutcome] = useState<WizardOutcome | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // The OPTIONAL "import from character" step (M7-02). It only pre-fills the
  // class/spec/level fields below; the player still edits them and always
  // chooses the habits. Habits/click rate/AoE/cooldown mode are never imported.
  const [importRegion, setImportRegion] = useState<BlizzardRegion>("us");
  const [importRealm, setImportRealm] = useState("");
  const [importName, setImportName] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [imported, setImported] = useState<CharacterPrefill | null>(null);

  const specs = useMemo(() => specsOf(classId), [classId]);

  // The imported character's talent-loadout spell ids (M7-04), as a set for the
  // timeline's "you have this talent" marks. It only applies while the imported
  // character still matches the form; any manual edit clears `imported` below.
  const talentSet = useMemo(
    () =>
      imported && imported.specId === specId
        ? loadoutTalentSet(imported.talentSpellIds ?? [])
        : undefined,
    [imported, specId],
  );

  // The level timeline for the current spec — recomputed when the spec or the
  // imported loadout changes, then read at the chosen level. The slider scrubs
  // `level`, so this stays put while the "active vs dormant" split re-renders
  // live. Passing the loadout makes talent rows reflect this character.
  const timelineData = useMemo(
    () => timeline(specId, talentSet ? { characterTalents: talentSet } : undefined),
    [timeline, specId, talentSet],
  );

  // A level change (slider or number) invalidates any preview and no longer
  // matches an imported character; both controls funnel through here.
  const onLevelChange = useCallback((next: number) => {
    setLevel(next);
    setOutcome(null);
    setSavedName(null);
    setImported(null);
  }, []);

  // Close on Escape, matching the rest of the app's dismissable panels.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Restore the last spec/level/habits when the wizard opens (M9-05), so it no
  // longer resets to Paladin/Ret/70 every time. This is React's sanctioned
  // "adjust state while rendering" pattern rather than an effect: it seeds the
  // form from the stored preference exactly once per open, as soon as the value
  // is available (the store loads asynchronously, so it may arrive after open).
  // `restoreApplied` also gates the persist effect below, so the built-in
  // defaults never clobber what is on disk before the restore has run.
  const [restoreApplied, setRestoreApplied] = useState(false);
  if (!open && restoreApplied) {
    // Re-arm on close so the next open restores afresh.
    setRestoreApplied(false);
  } else if (open && !restoreApplied && wizardDefaults !== undefined) {
    // `undefined` means the store is still loading (or the wizard is used with
    // no preferences wired); wait for a real `null`/value before seeding.
    if (wizardDefaults) {
      setClassId(wizardDefaults.classId);
      setSpecId(wizardDefaults.specId);
      setLevel(wizardDefaults.level);
      setHabits(wizardDefaults.habits);
    }
    setRestoreApplied(true);
  }

  // Persist the spec/level/habits whenever they change, once the restore has
  // run (M9-05). Fire-and-forget through the parent callback: local storage is
  // a convenience, never on the critical path — a save failure never blocks the
  // wizard.
  useEffect(() => {
    if (!open || !restoreApplied) return;
    onWizardDefaultsChange?.({ classId, specId, level, habits });
  }, [open, restoreApplied, classId, specId, level, habits, onWizardDefaultsChange]);

  const onPickClass = useCallback((nextClassId: number) => {
    setClassId(nextClassId);
    const firstSpec = specsOf(nextClassId)[0];
    if (firstSpec) setSpecId(firstSpec.specId);
    setOutcome(null);
    setSavedName(null);
    // A manual class change no longer matches the imported character.
    setImported(null);
  }, []);

  const setHabit = useCallback((key: keyof WizardHabits, value: boolean) => {
    setHabits((prev) => ({ ...prev, [key]: value }));
    setOutcome(null);
    setSavedName(null);
  }, []);

  const runImport = useCallback(async () => {
    if (importRealm.trim().length === 0 || importName.trim().length === 0) return;
    setImporting(true);
    setImportError(null);
    setImported(null);
    try {
      const prefill = await importCharacter({
        region: importRegion,
        realm: importRealm.trim(),
        name: importName.trim(),
      });
      // Pre-fill class → spec → level directly (not via onPickClass, which
      // would reset the spec to the class's first). The player can still edit
      // every field afterwards.
      setClassId(prefill.classId);
      setSpecId(prefill.specId);
      setLevel(prefill.level);
      setImported(prefill);
      // A fresh import invalidates any prior preview.
      setOutcome(null);
      setSavedName(null);
    } catch (cause) {
      // The caller's message is honest and secret-free; show it and let the
      // player fill the wizard in manually — the import never blocks the wizard.
      setImportError(
        cause instanceof Error
          ? cause.message
          : "The import did not work. Fill the wizard in below instead.",
      );
      setImported(null);
    } finally {
      setImporting(false);
    }
  }, [importCharacter, importRegion, importRealm, importName]);

  // Prefill the form from a saved-roster character (M9-05), exactly as a fresh
  // import would: class / spec / level and the talent loadout, which the player
  // can still edit before generating. Local data only — no network call.
  const applySavedCharacter = useCallback((character: CharacterRecord) => {
    setClassId(character.classId);
    setSpecId(character.specId);
    setLevel(character.level);
    setImported({
      level: character.level,
      classId: character.classId,
      specId: character.specId,
      className: character.className,
      specName: character.specName,
      talentSpellIds: character.talentSpellIds,
    });
    setImportError(null);
    setOutcome(null);
    setSavedName(null);
  }, []);

  // Save the just-imported character to the local roster (M9-05), so it is
  // offered on the next open without another Blizzard call. The region/realm/
  // name come from what the player typed; the rest from the import result.
  const saveImportedToRoster = useCallback(() => {
    if (!imported || !onSaveCharacter) return;
    void onSaveCharacter({
      region: importRegion,
      realm: importRealm.trim(),
      name: importName.trim(),
      classId: imported.classId,
      specId: imported.specId,
      level: imported.level,
      className: imported.className,
      specName: imported.specName,
      talentSpellIds: imported.talentSpellIds,
    });
  }, [imported, onSaveCharacter, importRegion, importRealm, importName]);

  const generate = useCallback(() => {
    setSaveError(null);
    setSavedName(null);
    // Pass the imported character's talent loadout (M7-04) only while it still
    // matches the chosen spec, so the bundle's known-spell context reflects this
    // character; a manual spec change clears `imported` and falls back to the
    // spec baseline.
    const talentSpellIds =
      imported && imported.specId === specId ? imported.talentSpellIds : undefined;
    const result = buildBundle({ specId, level, habits, talentSpellIds });
    setOutcome(result);
    if (result.status === "ready") {
      setName(defaultName(specId, level));
    }
  }, [buildBundle, specId, level, habits, imported]);

  const save = useCallback(async () => {
    if (!outcome || outcome.status !== "ready") return;
    // The validator gate: a bundle with any error never becomes a revision.
    // Warnings inform but do not block (ticket M4-03); only `report.errors` do.
    if (outcome.bundle.report.errors.length > 0) return;
    const trimmed = name.trim();
    if (trimmed.length === 0) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({ name: trimmed, outcome });
      setSavedName(trimmed);
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : "Could not save the rotation.");
    } finally {
      setSaving(false);
    }
  }, [outcome, name, onSave]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 sm:p-8"
      data-testid="wizard-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="wizard-modal"
        className="w-full max-w-2xl rounded-lg border border-line bg-surface p-5 shadow-xl sm:p-6"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-xl font-semibold tracking-tight">
            Build a rotation
          </h2>
          <button
            type="button"
            onClick={onClose}
            data-testid="wizard-close"
            className="text-sm text-fg-muted hover:text-fg"
            aria-label="Close the wizard"
          >
            Close
          </button>
        </div>

        {/* The standing honesty disclosure: always shown, never gated on habits. */}
        <p
          data-testid="wizard-disclosure"
          className="mb-5 rounded-md border border-line bg-background p-3 text-sm text-fg-muted"
        >
          {HONESTY_DISCLOSURE}
        </p>

        {/*
          The OPTIONAL "import from character" step (M7-02). It pre-fills only
          the class / spec / level fields below — the player still edits them
          and always chooses the habits. The Blizzard call is server-side; the
          browser never holds the client-credentials secret (ADR-0007).
        */}
        <fieldset
          data-testid="wizard-import"
          className="mb-5 rounded-md border border-line bg-background p-3"
        >
          <legend className="px-1 text-sm font-medium">Import from a character (optional)</legend>
          <p className="mb-3 text-xs text-fg-muted">
            Name a character to pre-fill its class, spec, level and active talent loadout, so the
            timeline below shows which abilities <em>this</em> character has. That is all this reads
            — you still choose how you play below, and you can edit any field. You can also skip
            this and fill it in yourself.
          </p>
          {savedCharacters && savedCharacters.length > 0 ? (
            <div data-testid="wizard-roster" className="mb-3">
              <p className="mb-1 text-xs font-medium text-fg-muted">
                Saved characters — kept on this device only, no account needed. Pick one to
                pre-fill.
              </p>
              <ul className="flex flex-col gap-1.5">
                {savedCharacters.map((character) => (
                  <li
                    key={character.id}
                    data-testid="wizard-roster-entry"
                    data-character-id={character.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-line bg-surface px-3 py-2 text-sm"
                  >
                    <button
                      type="button"
                      data-testid="wizard-roster-use"
                      onClick={() => applySavedCharacter(character)}
                      className="min-w-0 flex-1 truncate text-left text-fg hover:text-accent"
                    >
                      <span className="font-medium">{character.name}</span>
                      <span className="text-fg-muted">
                        {" "}
                        — {character.specName} {character.className}, level {character.level} (
                        {character.realm}-{character.region.toUpperCase()})
                      </span>
                    </button>
                    {onRemoveCharacter ? (
                      <button
                        type="button"
                        data-testid="wizard-roster-remove"
                        onClick={() => void onRemoveCharacter(character.id)}
                        aria-label={`Remove ${character.name} from saved characters`}
                        className="shrink-0 text-xs text-fg-muted hover:text-danger"
                      >
                        Remove
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-sm" htmlFor={importRegionId}>
              <span className="font-medium">Region</span>
              <select
                id={importRegionId}
                data-testid="wizard-import-region"
                value={importRegion}
                onChange={(event) => setImportRegion(event.target.value as BlizzardRegion)}
                className="rounded-md border border-line bg-surface px-3 py-2 text-sm text-fg"
              >
                {IMPORT_REGIONS.map((region) => (
                  <option key={region} value={region}>
                    {region.toUpperCase()}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm" htmlFor={importRealmId}>
              <span className="font-medium">Realm</span>
              <input
                id={importRealmId}
                data-testid="wizard-import-realm"
                type="text"
                value={importRealm}
                onChange={(event) => setImportRealm(event.target.value)}
                placeholder="Area 52"
                className="rounded-md border border-line bg-surface px-3 py-2 text-sm text-fg"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm" htmlFor={importNameId}>
              <span className="font-medium">Character</span>
              <input
                id={importNameId}
                data-testid="wizard-import-name"
                type="text"
                value={importName}
                onChange={(event) => setImportName(event.target.value)}
                placeholder="Name"
                className="rounded-md border border-line bg-surface px-3 py-2 text-sm text-fg"
              />
            </label>
          </div>
          <button
            type="button"
            onClick={runImport}
            data-testid="wizard-import-submit"
            disabled={
              importing || importRealm.trim().length === 0 || importName.trim().length === 0
            }
            className="mt-3 rounded-md border border-line bg-surface px-4 py-2 text-sm font-semibold text-fg hover:border-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            {importing ? "Importing…" : "Import character"}
          </button>
          {imported ? (
            <p data-testid="wizard-import-result" className="mt-2 text-sm text-fg-muted">
              Imported <span className="font-medium text-fg">{imported.specName}</span>{" "}
              {imported.className} at level {imported.level}
              {imported.talentSpellIds && imported.talentSpellIds.length > 0
                ? `, with ${imported.talentSpellIds.length} talent${
                    imported.talentSpellIds.length === 1 ? "" : "s"
                  } from the active loadout`
                : " (no talent loadout was available — using the spec baseline)"}
              . Edit anything below before you generate.
            </p>
          ) : null}
          {imported &&
          onSaveCharacter &&
          importRealm.trim().length > 0 &&
          importName.trim().length > 0 ? (
            <button
              type="button"
              data-testid="wizard-roster-save"
              onClick={saveImportedToRoster}
              className="mt-2 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-fg hover:border-accent"
            >
              Save this character for next time
            </button>
          ) : null}
          {importError ? (
            <p role="alert" data-testid="wizard-import-error" className="mt-2 text-sm text-danger">
              {importError}
            </p>
          ) : null}
        </fieldset>

        <fieldset className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <legend className="sr-only">Character</legend>

          <label className="flex flex-col gap-1 text-sm" htmlFor={classSelectId}>
            <span className="font-medium">Class</span>
            <select
              id={classSelectId}
              data-testid="wizard-class"
              value={classId}
              onChange={(event) => onPickClass(Number(event.target.value))}
              className="rounded-md border border-line bg-background px-3 py-2 text-sm text-fg"
            >
              {CLASSES.map((c) => (
                <option key={c.classId} value={c.classId}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-sm" htmlFor={specSelectId}>
            <span className="font-medium">Specialization</span>
            <select
              id={specSelectId}
              data-testid="wizard-spec"
              value={specId}
              onChange={(event) => {
                setSpecId(Number(event.target.value));
                setOutcome(null);
                setSavedName(null);
                setImported(null);
              }}
              className="rounded-md border border-line bg-background px-3 py-2 text-sm text-fg"
            >
              {specs.map((s) => (
                <option key={s.specId} value={s.specId}>
                  {s.name}
                  {hasTemplate(s.specId) ? " (template ready)" : ""}
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-col gap-1 text-sm sm:col-span-2">
            <div className="flex items-center justify-between gap-3">
              <label className="font-medium" htmlFor={levelSliderId}>
                Level
              </label>
              <input
                id={levelId}
                data-testid="wizard-level"
                type="number"
                aria-label="Level"
                min={MIN_LEVEL}
                max={MAX_LEVEL}
                value={level}
                onChange={(event) => onLevelChange(Number(event.target.value))}
                className="w-20 rounded-md border border-line bg-background px-3 py-2 text-sm text-fg"
              />
            </div>
            <input
              id={levelSliderId}
              data-testid="wizard-level-slider"
              type="range"
              min={MIN_LEVEL}
              max={MAX_LEVEL}
              value={level}
              aria-valuetext={`level ${level}`}
              onChange={(event) => onLevelChange(Number(event.target.value))}
              className="w-full accent-accent"
            />
            <p className="text-xs text-fg-muted">
              Drag to see what unlocks as you level. A GSE macro skips a spell you have not learned
              yet, so the sequence grows into itself — plain <code>/cast</code>, never a stalling{" "}
              <code>/castsequence</code>.
            </p>
          </div>
        </fieldset>

        <LevelTimeline data={timelineData} level={level} />

        <fieldset className="mb-5">
          <legend className="mb-2 text-sm font-medium">Play habits</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <HabitToggle
              testid="wizard-habit-aoe"
              label="Default to the AoE version"
              checked={habits.aoe}
              onChange={(v) => setHabit("aoe", v)}
            />
            <HabitToggle
              testid="wizard-habit-cooldowns"
              label="Include burst cooldowns (hold Alt)"
              checked={habits.cooldowns}
              onChange={(v) => setHabit("cooldowns", v)}
            />
            <HabitToggle
              testid="wizard-habit-pet"
              label="I use a pet"
              checked={habits.pet}
              onChange={(v) => setHabit("pet", v)}
            />
            <HabitToggle
              testid="wizard-habit-autotarget"
              label="Auto-target enemies"
              checked={habits.autoTarget}
              onChange={(v) => setHabit("autoTarget", v)}
            />
          </div>
        </fieldset>

        <button
          type="button"
          onClick={generate}
          data-testid="wizard-generate"
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-background"
        >
          Generate preview
        </button>

        {outcome ? (
          <div className="mt-6 border-t border-line pt-5">
            <WizardPreview
              outcome={outcome}
              name={name}
              nameId={nameId}
              onNameChange={setName}
              onSave={save}
              saving={saving}
              savedName={savedName}
              saveError={saveError}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

interface HabitToggleProps {
  testid: string;
  label: string;
  checked: boolean;
  onChange(value: boolean): void;
}

function HabitToggle({ testid, label, checked, onChange }: HabitToggleProps) {
  return (
    <label className="flex items-center gap-2 rounded-md border border-line bg-background px-3 py-2 text-sm">
      <input
        type="checkbox"
        data-testid={testid}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

/**
 * The live "grows with you" timeline (M4-05): every spell the template's
 * level-filtered groups introduce, split at the slider's level into the ones in
 * the rotation now and the ones dormant until later, plus the talent-gated
 * spells. Recomputes as the slider moves, so the player watches abilities wake
 * up as they drag the level up.
 *
 * Nothing here implies the sequence reacts to combat state: a dormant line is a
 * `/cast <id>` the secure button skips until the character has learned the
 * spell, and the copy says exactly that. Names and unlock levels are game data
 * at a named version, never a string constant and never from Blizzard.
 */
function LevelTimeline({ data, level }: { data: WizardTimeline; level: number }) {
  // No template for this spec: the modal's no-template path carries the copy on
  // generate; the timeline stays quiet rather than showing an empty list.
  if (data.status === "none") return null;

  const { rows, gameVersion, floor } = data;
  const levelRows = rows.filter((row) => row.unlockLevel !== null);
  const talentRows = rows.filter((row) => row.talent);
  const activeCount = levelRows.filter((row) => (row.unlockLevel ?? 0) <= level).length;

  return (
    <section
      data-testid="wizard-timeline"
      aria-label="What unlocks as you level"
      className="mb-5 rounded-md border border-line bg-background p-3"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold">Grows with you</h3>
        <span className="text-xs text-fg-muted">Game data for {gameVersion}</span>
      </div>
      <p data-testid="wizard-timeline-summary" className="mt-1 text-xs text-fg-muted">
        At level {level}, {activeCount} of {levelRows.length} level-learned abilities are in this
        rotation. This template starts at level {floor}; slide up to see when the rest wake up.
      </p>
      {levelRows.length === 0 && talentRows.length === 0 ? (
        <p className="mt-2 text-sm text-fg-muted">
          Every ability in this template is talent-gated; move the slider on a levelling character
          to see the level lines.
        </p>
      ) : (
        <ul className="mt-2 space-y-1 text-sm">
          {levelRows.map((row) => {
            const unlockLevel = row.unlockLevel ?? 0;
            const active = unlockLevel <= level;
            return (
              <li
                key={`lvl-${row.spellId}`}
                data-testid="wizard-timeline-entry"
                data-spell-id={row.spellId}
                data-active={active ? "true" : "false"}
                className={`flex items-center justify-between gap-3 rounded px-2 py-1 ${
                  active ? "text-fg" : "text-fg-muted"
                }`}
              >
                <span className={active ? "font-medium" : ""}>{row.name}</span>
                <span className="text-xs">
                  {active
                    ? `in your rotation (from level ${unlockLevel})`
                    : `dormant — unlocks at level ${unlockLevel}`}
                </span>
              </li>
            );
          })}
          {talentRows.map((row) => (
            <li
              key={`tal-${row.spellId}`}
              data-testid="wizard-timeline-entry"
              data-spell-id={row.spellId}
              data-active="talent"
              data-taken={row.taken === undefined ? undefined : row.taken ? "true" : "false"}
              className={`flex items-center justify-between gap-3 rounded px-2 py-1 ${
                row.taken ? "text-fg" : "text-fg-muted"
              }`}
            >
              <span className={row.taken ? "font-medium" : ""}>{row.name}</span>
              <span className="text-xs">{talentLabel(row)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface WizardPreviewProps {
  outcome: WizardOutcome;
  name: string;
  nameId: string;
  onNameChange(name: string): void;
  onSave(): void;
  saving: boolean;
  savedName: string | null;
  saveError: string | null;
}

function WizardPreview({
  outcome,
  name,
  nameId,
  onNameChange,
  onSave,
  saving,
  savedName,
  saveError,
}: WizardPreviewProps) {
  if (outcome.status === "no-template") {
    const specName = specDisplayName(outcome.specId) ?? `spec ${outcome.specId}`;
    return (
      <p
        data-testid="wizard-no-template"
        className="rounded-md border border-line bg-background p-4 text-sm text-fg-muted"
      >
        There is no rotation template for {specName} yet. The wizard ships templates for{" "}
        {formatList(coveredSpecNames())} today; more specs arrive later. Nothing is generated rather
        than hand you a macro that would not play well.
      </p>
    );
  }

  if (outcome.status === "below-floor") {
    const specName = specDisplayName(outcome.specId) ?? `spec ${outcome.specId}`;
    return (
      <p
        data-testid="wizard-below-floor"
        className="rounded-md border border-line bg-background p-4 text-sm text-fg-muted"
      >
        At level {outcome.level}, {specName} has too few abilities to weave into a one-button
        rotation — it is still an Initial spec, below this template&rsquo;s floor of level{" "}
        {outcome.floor}. Come back at level {outcome.floor} and the wizard will build the bundle.
      </p>
    );
  }

  const { bundle } = outcome;
  const { report } = bundle;
  const routeKeys = Object.keys(report.stepCount);
  const hasErrors = report.errors.length > 0;

  return (
    <div data-testid="wizard-preview" className="space-y-4">
      <h3 className="text-lg font-semibold">Preview</h3>

      <section data-testid="wizard-stepcounts" aria-label="Compiled step budget">
        <h4 className="text-sm font-semibold">Step budget</h4>
        {/*
          The honest failure framing. Over 255 compiled steps (or 255 characters
          in a block) the macro FAILS IN GAME with an unreadable Lua "function or
          expression too complex" error — it does not stall. (A stall is the
          /castsequence-on-an-unlearned-spell mode, a different failure entirely.)
        */}
        <p className="mt-1 text-xs text-fg-muted">
          GSE compiles each version to a fixed list of steps. A version over {MACRO_STEP_LIMIT}{" "}
          compiled steps, or any block over {MACRO_TEXT_LIMIT} characters, fails in game with a Lua
          &ldquo;function or expression too complex&rdquo; error the player cannot read. Here are
          the numbers before you save.
        </p>
        <ul className="mt-2 space-y-2 text-sm">
          {routeKeys.map((key) => {
            const steps = report.stepCount[key] ?? 0;
            const lengths = report.blockLengths[key] ?? {};
            const longest = Object.values(lengths).reduce((max, len) => Math.max(max, len), 0);
            const stepsOver = steps > MACRO_STEP_LIMIT;
            const blockOver = longest > MACRO_TEXT_LIMIT;
            const routeOver = stepsOver || blockOver;
            return (
              <li
                key={key}
                data-testid={`wizard-route-${key}`}
                data-over-budget={routeOver ? "true" : "false"}
                className={`rounded-md border bg-background p-3 ${
                  routeOver ? "border-danger" : "border-line"
                }`}
              >
                <p
                  data-testid={`wizard-stepcount-${key}`}
                  className={`font-medium ${stepsOver ? "text-danger" : ""}`}
                >
                  {routeLabel(key)}: {steps} of {MACRO_STEP_LIMIT} compiled steps
                </p>
                <p
                  className={`text-xs ${blockOver ? "text-danger" : "text-fg-muted"}`}
                  data-testid={`wizard-longest-${key}`}
                >
                  longest block {longest} of {MACRO_TEXT_LIMIT} characters
                </p>
                {routeOver ? (
                  <p
                    role="alert"
                    data-testid={`wizard-budget-over-${key}`}
                    className="mt-1 text-xs font-medium text-danger"
                  >
                    Over the limit — this macro fails in game with a Lua error the player cannot
                    read.
                  </p>
                ) : null}
                <ul data-testid={`wizard-blocklengths-${key}`} className="mt-1 space-y-0.5">
                  {Object.entries(lengths).map(([path, len]) => (
                    <li
                      key={path}
                      className={`font-mono text-xs ${
                        len > MACRO_TEXT_LIMIT ? "text-danger" : "text-fg-muted"
                      }`}
                    >
                      {path}: {len} of {MACRO_TEXT_LIMIT}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      </section>

      <section data-testid="wizard-drops" aria-label="Abilities that unlock later">
        <h4 className="text-sm font-semibold">Grows as you level</h4>
        {report.drops.length === 0 ? (
          <p className="mt-1 text-sm text-fg-muted">
            Every ability in this template is available at your level.
          </p>
        ) : (
          <ul className="mt-1 space-y-0.5 text-sm text-fg-muted">
            {report.drops.map((drop) => (
              <li key={`${drop.group}-${drop.index}`} data-testid="wizard-drop">
                {drop.label}
              </li>
            ))}
          </ul>
        )}
      </section>

      <FindingsSection errors={report.errors} warnings={report.warnings} />

      {hasErrors ? (
        <p
          role="alert"
          data-testid="wizard-gate-blocked"
          className="rounded-md border border-danger bg-background p-3 text-sm text-danger"
        >
          Saving is disabled while this bundle has {report.errors.length} validation error
          {report.errors.length === 1 ? "" : "s"}. A macro GSE rejects is worse than none — fix the
          error{report.errors.length === 1 ? "" : "s"} above, then save.
        </p>
      ) : null}

      <details data-testid="wizard-guide">
        <summary className="cursor-pointer text-sm font-semibold">Activation guide</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-fg-muted">
          {bundle.guide.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ol>
      </details>

      {bundle.stubMacro ? (
        <section data-testid="wizard-stub" aria-label="Stub macro">
          <h4 className="text-sm font-semibold">Stub macro</h4>
          <pre className="mt-1 overflow-x-auto rounded-md border border-line bg-background p-3 font-mono text-xs">
            {bundle.stubMacro}
          </pre>
        </section>
      ) : null}

      <div className="border-t border-line pt-4">
        <label className="flex flex-col gap-1 text-sm" htmlFor={nameId}>
          <span className="font-medium">Save as</span>
          <input
            id={nameId}
            data-testid="wizard-name"
            type="text"
            value={name}
            onChange={(event) => onNameChange(event.target.value)}
            className="rounded-md border border-line bg-background px-3 py-2 text-sm text-fg"
          />
        </label>
        <button
          type="button"
          onClick={onSave}
          data-testid="wizard-save"
          disabled={saving || hasErrors || name.trim().length === 0}
          aria-describedby={hasErrors ? "wizard-gate-reason" : undefined}
          className="mt-3 rounded-md bg-accent px-4 py-2 text-sm font-semibold text-background disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save to workspace"}
        </button>
        {hasErrors ? (
          <p id="wizard-gate-reason" data-testid="wizard-save-disabled-reason" className="sr-only">
            Save is disabled: the validator found {report.errors.length} error
            {report.errors.length === 1 ? "" : "s"} in this bundle.
          </p>
        ) : null}
        {savedName ? (
          <p data-testid="wizard-saved" className="mt-2 text-sm text-fg-muted">
            Saved &ldquo;{savedName}&rdquo; as a new revision. It is in your workspace as an
            immutable revision you can revise.
          </p>
        ) : null}
        {saveError ? (
          <p role="alert" data-testid="wizard-save-error" className="mt-2 text-sm text-danger">
            {saveError}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The validator findings: every `E_…` error and `W_…` warning the report
 * carries, each shown with its rule id, severity and message (and the fix when
 * the rule offers one) — not just a count. Errors gate the save (rendered by the
 * caller); warnings inform but never block (ticket M4-03: over-Discord length,
 * `W_CHECKSUM_PRESENT` and the rest are advisory).
 */
function FindingsSection({
  errors,
  warnings,
}: {
  errors: readonly Finding[];
  warnings: readonly Finding[];
}) {
  if (errors.length === 0 && warnings.length === 0) {
    return (
      <section data-testid="wizard-findings" aria-label="Validator findings">
        <h4 className="text-sm font-semibold">Validation</h4>
        <p data-testid="wizard-findings-clean" className="mt-1 text-sm text-fg-muted">
          The validator found no errors or warnings. This bundle is clean.
        </p>
      </section>
    );
  }

  return (
    <section data-testid="wizard-findings" aria-label="Validator findings">
      <h4 className="text-sm font-semibold">Validation</h4>
      <ul className="mt-2 space-y-2 text-sm">
        {errors.map((finding, i) => (
          <FindingRow key={`e-${finding.ruleId}-${i}`} finding={finding} />
        ))}
        {warnings.map((finding, i) => (
          <FindingRow key={`w-${finding.ruleId}-${i}`} finding={finding} />
        ))}
      </ul>
    </section>
  );
}

function FindingRow({ finding }: { finding: Finding }) {
  const isError = finding.severity === "error";
  return (
    <li
      data-testid="wizard-finding"
      data-rule-id={finding.ruleId}
      data-severity={finding.severity}
      role={isError ? "alert" : undefined}
      className={`rounded-md border bg-background p-3 ${
        isError ? "border-danger" : "border-warning"
      }`}
    >
      <p className="flex items-center gap-2">
        <span
          data-testid="wizard-finding-rule"
          className={`rounded px-1.5 py-0.5 font-mono text-xs font-semibold ${
            isError ? "text-danger" : "text-warning"
          }`}
        >
          {finding.ruleId}
        </span>
        <span className="text-xs uppercase tracking-wide text-fg-muted">
          {isError ? "Error" : "Warning"}
        </span>
      </p>
      <p className="mt-1 text-sm text-fg">{finding.message}</p>
      {finding.fix ? (
        <p className="mt-1 text-xs text-fg-muted">
          <span className="font-medium">Fix:</span> {finding.fix}
        </p>
      ) : null}
    </li>
  );
}
