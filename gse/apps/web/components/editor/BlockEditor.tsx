"use client";

import { useId, useMemo, useState } from "react";

import type { Sequence } from "@gse/core";
import { createSpellResolver, CURRENT_GAME_VERSION } from "@gse/wow-data";

import {
  findingsForVersion,
  overStepLimit,
  sequenceFindings,
  stepCountForVersion,
} from "@/lib/editor/editor-report";
import { GSE_STEP_LIMIT } from "@/lib/editor/limits";
import { getVersion } from "@/lib/editor/sequence-model";
import { useBlockEditor } from "@/lib/editor/use-block-editor";

import { BlockList } from "./BlockList";
import { ClickSimulator } from "./ClickSimulator";
import { FindingList } from "./FindingList";
import { StepFunctionSelect } from "./StepFunctionSelect";
import { VersionRouting } from "./VersionRouting";
import { VersionTabs } from "./VersionTabs";
import { WowheadTooltips } from "./WowheadTooltips";

/** `SpecID` 0 is Global — no class chosen — so spell knowledge cannot be graded. */
const GLOBAL_SPEC_ID = 0;

type EditorView = "edit" | "simulate";

export interface BlockEditorProps {
  /** The creation being edited. */
  creationName: string;
  /** Load the latest revision body, or `null` when the creation has no revision yet. */
  load: () => Promise<Sequence | null>;
  /** Persist the working body as a new immutable revision. */
  save: (body: Sequence) => Promise<void>;
  /** Return to the workspace. */
  onClose(): void;
  /** The stored simulator click rate to start from (M9-05, ms per click). */
  clickRateMs?: number;
  /** Persist the chosen simulator click rate (M9-05). */
  onClickRateChange?(clickRateMs: number): void;
}

/**
 * The block editor for a Sequence creation (M2-03): version tabs, the six block
 * types, the four step functions, per-block validation and length, and a live
 * compiled step count — every number from `@gse/core`. Saving writes a new
 * immutable revision; the old one is never touched.
 */
export function BlockEditor({
  creationName,
  load,
  save,
  onClose,
  clickRateMs,
  onClickRateChange,
}: BlockEditorProps) {
  const editor = useBlockEditor({ name: creationName, load, save });
  const labelId = useId();
  const versionStepFnId = useId();
  const [view, setView] = useState<EditorView>("edit");

  const activeStepCount = stepCountForVersion(editor.report.report, editor.activeVersionKey);
  const versionFindings = findingsForVersion(editor.report.report, editor.activeVersionKey);
  const seqFindings = sequenceFindings(editor.report.report);
  const overLimit = overStepLimit(activeStepCount);

  // Spell knowledge for the click simulator: read the sequence's own SpecID and
  // resolve against the current game data. A missing or Global SpecID leaves the
  // class unknown, so nothing is graded dormant and the simulator says so.
  const specId = editor.body.MetaData?.SpecID;
  const knownSpellsAt = useMemo(() => {
    if (specId === undefined || specId === GLOBAL_SPEC_ID) return undefined;
    const resolver = createSpellResolver(CURRENT_GAME_VERSION);
    return (level: number) => resolver.knownAt(specId, level);
  }, [specId]);

  return (
    <section aria-label={`Editing ${creationName}`} className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <button
            type="button"
            data-testid="editor-close"
            onClick={onClose}
            className="mb-1 text-xs text-fg-muted hover:text-fg"
          >
            ← Back to workspace
          </button>
          <h2 className="text-xl font-semibold tracking-tight">{creationName}</h2>
          <p className="text-xs text-fg-muted">
            Sequence · validated against WoW {CURRENT_GAME_VERSION}. Saving keeps a new revision;
            earlier revisions are never changed.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {editor.saveStatus === "saved" && !editor.dirty ? (
            <span data-testid="save-status" className="text-xs text-success">
              Saved
            </span>
          ) : null}
          <button
            type="button"
            data-testid="editor-save"
            disabled={editor.status !== "ready" || editor.saveStatus === "saving"}
            onClick={() => void editor.saveRevision()}
            className="rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-background disabled:opacity-50"
          >
            {editor.saveStatus === "saving" ? "Saving…" : "Save revision"}
          </button>
        </div>
      </header>

      {editor.status === "loading" ? (
        <p data-testid="editor-loading" className="text-sm text-fg-muted">
          Opening this sequence…
        </p>
      ) : null}

      {editor.status === "error" ? (
        <p
          role="alert"
          className="rounded-md border border-danger bg-surface p-3 text-sm text-danger"
        >
          {editor.error ?? "Could not open this sequence."}
        </p>
      ) : null}

      {editor.saveStatus === "error" ? (
        <p
          role="alert"
          className="rounded-md border border-danger bg-surface p-3 text-sm text-danger"
        >
          {editor.saveError ?? "Could not save this revision."}
        </p>
      ) : null}

      {editor.status === "ready" ? (
        <>
          <div
            role="tablist"
            aria-label="Editor view"
            className="flex gap-1 rounded-md border border-line bg-surface p-1 text-sm"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === "edit"}
              data-testid="view-edit"
              onClick={() => setView("edit")}
              className={`rounded px-3 py-1 font-medium ${
                view === "edit" ? "bg-accent text-background" : "text-fg-muted hover:text-fg"
              }`}
            >
              Edit blocks
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "simulate"}
              data-testid="view-simulate"
              onClick={() => setView("simulate")}
              className={`rounded px-3 py-1 font-medium ${
                view === "simulate" ? "bg-accent text-background" : "text-fg-muted hover:text-fg"
              }`}
            >
              Click simulator
            </button>
          </div>

          <VersionTabs
            body={editor.body}
            versionKeys={editor.versionKeys}
            activeVersionKey={editor.activeVersionKey}
            stepCountFor={(key) => stepCountForVersion(editor.report.report, key)}
            onSelect={editor.selectVersion}
            onAdd={editor.addVersion}
            onRemove={editor.removeVersion}
          />

          {view === "edit" ? (
            <>
              {/* The Wowhead widget draws spell icons and tooltips for the
                  spell anchors SpellField renders (the app's sanctioned icon
                  path; no committed Blizzard art). Loaded once for the editor. */}
              <WowheadTooltips />
              <div className="rounded-md border border-line bg-surface p-4">
                <div className="mb-4 grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label htmlFor={labelId} className="text-xs font-medium text-fg-muted">
                      Version label
                    </label>
                    <input
                      id={labelId}
                      data-testid="version-label"
                      value={editor.activeVersion?.Label ?? ""}
                      onChange={(event) => editor.patchActiveVersion({ Label: event.target.value })}
                      className="rounded-md border border-line bg-background px-2 py-1 text-sm text-fg"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <StepFunctionSelect
                      id={versionStepFnId}
                      label="Version step function"
                      value={editor.activeVersion?.StepFunction}
                      placeholder="None"
                      onChange={(value) => editor.patchActiveVersion({ StepFunction: value })}
                    />
                    <p className="text-xs text-fg-muted">
                      GSE ignores a step function set at the version level — set one on a Loop block
                      instead.
                    </p>
                  </div>
                </div>

                <div
                  data-testid="step-count"
                  data-over-limit={overLimit}
                  className={`mb-4 rounded-md border px-3 py-2 text-sm ${
                    overLimit ? "border-danger text-danger" : "border-line text-fg"
                  }`}
                >
                  <span className="font-semibold">
                    {activeStepCount ?? 0} / {GSE_STEP_LIMIT} compiled steps
                  </span>
                  {overLimit ? (
                    <span data-testid="step-count-warning" className="ml-2">
                      Over GSE&apos;s {GSE_STEP_LIMIT}-step limit — the macro will fail to compile
                      in game with a Lua error.
                    </span>
                  ) : (
                    <span className="ml-2 text-fg-muted">
                      The count is what this version compiles to, one step per click.
                    </span>
                  )}
                </div>

                {versionFindings.length > 0 ? (
                  <div className="mb-4">
                    <FindingList findings={versionFindings} testId="version-findings" />
                  </div>
                ) : null}

                <h3 className="mb-2 text-sm font-semibold tracking-wide text-fg-muted uppercase">
                  Blocks
                </h3>
                <BlockList
                  blocks={editor.activeActions}
                  versionKey={editor.activeVersionKey}
                  report={editor.report.report}
                  onChange={editor.setActiveActions}
                  testId="version-blocks"
                />
              </div>

              <VersionRouting
                versionKeys={editor.versionKeys}
                routeFor={editor.routeFor}
                versionLabel={(key) =>
                  getVersion(editor.body, key)?.Label?.trim() || `Version ${key}`
                }
                onRoute={editor.routeContext}
              />

              {seqFindings.length > 0 ? (
                <FindingList findings={seqFindings} testId="sequence-findings" />
              ) : null}

              {editor.report.error ? (
                <p
                  role="alert"
                  className="rounded-md border border-warning p-3 text-xs text-warning"
                >
                  Live validation could not run: {editor.report.error}
                </p>
              ) : null}
            </>
          ) : (
            <ClickSimulator
              body={editor.body}
              versionKey={editor.activeVersionKey}
              gameVersion={CURRENT_GAME_VERSION}
              knownSpellsAt={knownSpellsAt}
              clickRateMs={clickRateMs}
              onClickRateChange={onClickRateChange}
            />
          )}
        </>
      ) : null}
    </section>
  );
}
