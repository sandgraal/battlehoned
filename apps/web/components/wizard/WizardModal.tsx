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
 * The validator-gate / step-budget UI (M4-03), the version routing matrix
 * (M4-04) and the level slider (M4-05) are out of scope; their seams are left
 * intact.
 */
import { useCallback, useEffect, useId, useMemo, useState } from "react";

import { specDisplayName } from "@gse/wow-data";

import {
  buildWizardBundle,
  type ResolverFactory,
  type WizardHabits,
  type WizardInputs,
  type WizardOutcome,
} from "@/lib/wizard/build-bundle";
import {
  CLASSES,
  coveredSpecNames,
  hasTemplate,
  MAX_LEVEL,
  MIN_LEVEL,
  specsOf,
} from "@/lib/wizard/options";

/** GSE cannot read combat state — this line stands regardless of the chosen habits. */
const HONESTY_DISCLOSURE =
  "GSE cannot read the fight. It knows nothing about your buffs, cooldowns, resources, health or how many enemies are near. A GSE “priority” is a fixed order — statistical weighting compiled out of combat — not decision logic. Each key press advances the sequence one step no matter what is happening.";

const MACRO_TEXT_LIMIT = 255;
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

export function WizardModal({
  open,
  onClose,
  onSave,
  buildBundle = buildWizardBundle,
}: WizardModalProps) {
  const titleId = useId();
  const classSelectId = useId();
  const specSelectId = useId();
  const levelId = useId();
  const nameId = useId();

  const [classId, setClassId] = useState(DEFAULT_CLASS_ID);
  const [specId, setSpecId] = useState(DEFAULT_SPEC_ID);
  const [level, setLevel] = useState(DEFAULT_LEVEL);
  const [habits, setHabits] = useState<WizardHabits>(DEFAULT_HABITS);
  const [outcome, setOutcome] = useState<WizardOutcome | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const specs = useMemo(() => specsOf(classId), [classId]);

  // Close on Escape, matching the rest of the app's dismissable panels.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const onPickClass = useCallback((nextClassId: number) => {
    setClassId(nextClassId);
    const firstSpec = specsOf(nextClassId)[0];
    if (firstSpec) setSpecId(firstSpec.specId);
    setOutcome(null);
    setSavedName(null);
  }, []);

  const setHabit = useCallback((key: keyof WizardHabits, value: boolean) => {
    setHabits((prev) => ({ ...prev, [key]: value }));
    setOutcome(null);
    setSavedName(null);
  }, []);

  const generate = useCallback(() => {
    setSaveError(null);
    setSavedName(null);
    const result = buildBundle({ specId, level, habits });
    setOutcome(result);
    if (result.status === "ready") {
      setName(defaultName(specId, level));
    }
  }, [buildBundle, specId, level, habits]);

  const save = useCallback(async () => {
    if (!outcome || outcome.status !== "ready") return;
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

          <label className="flex flex-col gap-1 text-sm" htmlFor={levelId}>
            <span className="font-medium">Level</span>
            <input
              id={levelId}
              data-testid="wizard-level"
              type="number"
              min={MIN_LEVEL}
              max={MAX_LEVEL}
              value={level}
              onChange={(event) => {
                setLevel(Number(event.target.value));
                setOutcome(null);
                setSavedName(null);
              }}
              className="rounded-md border border-line bg-background px-3 py-2 text-sm text-fg"
            />
          </label>
        </fieldset>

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

  return (
    <div data-testid="wizard-preview" className="space-y-4">
      <h3 className="text-lg font-semibold">Preview</h3>

      <section data-testid="wizard-stepcounts" aria-label="Compiled step counts">
        <h4 className="text-sm font-semibold">Compiled steps and block lengths</h4>
        <p className="mt-1 text-xs text-fg-muted">
          A macro block over {MACRO_TEXT_LIMIT} characters, or a route over {MACRO_TEXT_LIMIT}{" "}
          compiled steps, fails in game — so here are the numbers before you save.
        </p>
        <ul className="mt-2 space-y-2 text-sm">
          {routeKeys.map((key) => {
            const steps = report.stepCount[key] ?? 0;
            const lengths = report.blockLengths[key] ?? {};
            const longest = Object.values(lengths).reduce((max, len) => Math.max(max, len), 0);
            return (
              <li
                key={key}
                data-testid={`wizard-route-${key}`}
                className="rounded-md border border-line bg-background p-3"
              >
                <p data-testid={`wizard-stepcount-${key}`} className="font-medium">
                  {routeLabel(key)}: {steps} compiled steps
                </p>
                <p className="text-xs text-fg-muted">
                  longest block {longest} of {MACRO_TEXT_LIMIT} characters
                </p>
                <ul data-testid={`wizard-blocklengths-${key}`} className="mt-1 space-y-0.5">
                  {Object.entries(lengths).map(([path, len]) => (
                    <li key={path} className="font-mono text-xs text-fg-muted">
                      {path}: {len}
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

      {report.errors.length > 0 ? (
        <p
          role="alert"
          data-testid="wizard-validation-errors"
          className="rounded-md border border-danger bg-background p-3 text-sm text-danger"
        >
          The validator flagged {report.errors.length} error
          {report.errors.length === 1 ? "" : "s"}: {report.errors.map((e) => e.ruleId).join(", ")}.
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
          disabled={saving || name.trim().length === 0}
          className="mt-3 rounded-md bg-accent px-4 py-2 text-sm font-semibold text-background disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save to workspace"}
        </button>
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
