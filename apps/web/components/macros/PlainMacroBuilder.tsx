"use client";

/**
 * The plain (non-GSE) WoW macro builder (M12-01, ADR-0016).
 *
 * Create, edit and delete plain character/account macros with insert helpers
 * for conditionals, modifiers, `/castsequence`, `#showtooltip` and target
 * lines. Validation reuses `@gse/core`'s macro-line check via
 * `validatePlainMacroBody` and flags WoW's 255-character limit; nothing here is
 * routed through the GSE codec.
 *
 * Honesty (hard invariant): the builder shows `MACRO_HONESTY_NOTE`, which
 * states a `[condition]` is press-time text selection, not combat-state
 * reactivity. No copy on this page implies a macro reacts to buffs, cooldowns,
 * resources, health or enemy count.
 */
import { useCallback, useId, useMemo, useRef, useState } from "react";

import { MACRO_HELPER_GROUPS, MACRO_HONESTY_NOTE, MACRO_STARTER_BODY } from "@/lib/macros/helpers";
import type { MacroDatabase } from "@/lib/macros/db";
import { MACRO_CHARACTER_LIMIT, type MacroScope, type PlainMacro } from "@/lib/macros/types";
import { useMacros } from "@/lib/macros/use-macros";
import { validatePlainMacroBody } from "@/lib/macros/validate";

export interface PlainMacroBuilderProps {
  /** Test seam: inject a `fake-indexeddb`-backed database. */
  makeDb?: () => MacroDatabase;
}

type Draft = {
  /** The macro being edited, or `null` for a new one. */
  id: string | null;
  name: string;
  scope: MacroScope;
  body: string;
};

const EMPTY_DRAFT: Draft = { id: null, name: "", scope: "character", body: MACRO_STARTER_BODY };

const SCOPE_LABEL: Record<MacroScope, string> = {
  character: "This character",
  account: "All characters (account-wide)",
};

export function PlainMacroBuilder({ makeDb }: PlainMacroBuilderProps) {
  const macros = useMacros(makeDb);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const nameId = useId();
  const scopeId = useId();
  const bodyId = useId();

  const validation = useMemo(
    () => validatePlainMacroBody(draft.body, macros.gameVersion),
    [draft.body, macros.gameVersion],
  );

  const trimmedName = draft.name.trim();
  const canSave = trimmedName.length > 0 && !validation.overLimit && !busy;

  const resetDraft = useCallback(() => setDraft(EMPTY_DRAFT), []);

  const startEdit = useCallback((macro: PlainMacro) => {
    setDraft({ id: macro.id, name: macro.name, scope: macro.scope, body: macro.body });
  }, []);

  const insertSnippet = useCallback((snippet: string) => {
    setDraft((current) => {
      const textarea = bodyRef.current;
      if (!textarea) return { ...current, body: current.body + snippet };
      const start = textarea.selectionStart ?? current.body.length;
      const end = textarea.selectionEnd ?? current.body.length;
      const next = current.body.slice(0, start) + snippet + current.body.slice(end);
      // Restore the caret just after the inserted text on the next tick.
      requestAnimationFrame(() => {
        textarea.focus();
        const caret = start + snippet.length;
        textarea.setSelectionRange(caret, caret);
      });
      return { ...current, body: next };
    });
  }, []);

  const handleSubmit = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (!canSave) return;
      setBusy(true);
      try {
        if (draft.id) {
          await macros.edit(draft.id, { name: trimmedName, scope: draft.scope, body: draft.body });
        } else {
          await macros.create({ name: trimmedName, scope: draft.scope, body: draft.body });
        }
        resetDraft();
      } finally {
        setBusy(false);
      }
    },
    [canSave, draft, macros, resetDraft, trimmedName],
  );

  const handleDelete = useCallback(
    async (macro: PlainMacro) => {
      await macros.remove(macro.id);
      if (draft.id === macro.id) resetDraft();
    },
    [draft.id, macros, resetDraft],
  );

  return (
    <main className="mx-auto w-full max-w-4xl px-5 py-12 sm:px-8">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Plain macro builder</h1>
        <p className="mt-2 max-w-2xl text-sm text-fg-muted">
          Build an ordinary WoW macro — conditionals, modifiers, <code>/castsequence</code>,{" "}
          <code>#showtooltip</code> and targeting — stored on this device. A plain macro is a
          separate kind of creation from a GSE sequence and is never turned into a GSE export.
        </p>
        <p
          data-testid="macro-honesty-note"
          className="mt-3 max-w-2xl rounded-md border border-line bg-surface p-3 text-xs text-fg-muted"
        >
          {MACRO_HONESTY_NOTE}
        </p>
      </header>

      <form
        data-testid="macro-form"
        onSubmit={handleSubmit}
        className="mb-8 flex flex-col gap-4 rounded-md border border-line bg-surface p-4"
      >
        <div className="flex flex-col gap-4 sm:flex-row">
          <div className="flex flex-1 flex-col gap-1">
            <label htmlFor={nameId} className="text-sm font-medium">
              Name
            </label>
            <input
              id={nameId}
              data-testid="macro-name"
              type="text"
              value={draft.name}
              onChange={(event) => setDraft((d) => ({ ...d, name: event.target.value }))}
              placeholder="e.g. Mouseover heal"
              autoComplete="off"
              className="rounded-md border border-line bg-background px-3 py-2 text-sm text-fg placeholder:text-fg-muted"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={scopeId} className="text-sm font-medium">
              Saved for
            </label>
            <select
              id={scopeId}
              data-testid="macro-scope"
              value={draft.scope}
              onChange={(event) =>
                setDraft((d) => ({ ...d, scope: event.target.value as MacroScope }))
              }
              className="rounded-md border border-line bg-background px-3 py-2 text-sm text-fg"
            >
              {(["character", "account"] as const).map((scope) => (
                <option key={scope} value={scope}>
                  {SCOPE_LABEL[scope]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">Insert a helper</legend>
          <div className="flex flex-col gap-2">
            {MACRO_HELPER_GROUPS.map((group) => (
              <div key={group.id} className="flex flex-wrap items-center gap-2">
                <span className="w-24 shrink-0 text-xs text-fg-muted">{group.title}</span>
                {group.helpers.map((helper) => (
                  <button
                    key={helper.id}
                    type="button"
                    data-testid={`helper-${helper.id}`}
                    onClick={() => insertSnippet(helper.snippet)}
                    title={helper.description}
                    className="rounded-md border border-line bg-background px-2 py-1 font-mono text-xs text-fg hover:border-accent"
                  >
                    {helper.label}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-col gap-1">
          <label htmlFor={bodyId} className="text-sm font-medium">
            Macro text
          </label>
          <textarea
            id={bodyId}
            ref={bodyRef}
            data-testid="macro-body"
            value={draft.body}
            onChange={(event) => setDraft((d) => ({ ...d, body: event.target.value }))}
            rows={6}
            spellCheck={false}
            className="rounded-md border border-line bg-background px-3 py-2 font-mono text-sm text-fg"
          />
          <p
            data-testid="macro-char-count"
            className={`text-xs ${validation.overLimit ? "text-danger" : "text-fg-muted"}`}
          >
            {validation.characterCount} / {MACRO_CHARACTER_LIMIT} characters
          </p>
        </div>

        {validation.findings.length > 0 ? (
          <ul data-testid="macro-findings" className="flex flex-col gap-1">
            {validation.findings.map((finding, index) => (
              <li
                key={`${finding.ruleId}-${index}`}
                data-testid="macro-finding"
                data-rule-id={finding.ruleId}
                className="rounded-md border border-danger px-2 py-1 text-xs text-danger"
              >
                <span className="font-semibold">Error · {finding.ruleId}</span>
                <span className="ml-1 text-fg">{finding.message}</span>
                {finding.fix ? (
                  <span className="ml-1 text-fg-muted">Fix: {finding.fix}</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p data-testid="macro-valid" className="text-xs text-fg-muted">
            No syntax problems found. This is a check of macro syntax and length, not of what the
            macro does in game.
          </p>
        )}

        <div className="flex items-center gap-3">
          <button
            type="submit"
            data-testid="macro-save"
            disabled={!canSave}
            className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-background disabled:cursor-not-allowed disabled:opacity-50"
          >
            {draft.id ? "Save changes" : "Create macro"}
          </button>
          {draft.id ? (
            <button
              type="button"
              data-testid="macro-cancel"
              onClick={resetDraft}
              className="text-sm text-fg-muted hover:text-fg"
            >
              Cancel
            </button>
          ) : null}
          {validation.overLimit ? (
            <span className="text-xs text-danger">
              Over WoW&apos;s {MACRO_CHARACTER_LIMIT}-character limit — trim it to save.
            </span>
          ) : null}
        </div>
      </form>

      <section aria-labelledby="macro-list-heading">
        <h2 id="macro-list-heading" className="mb-3 text-lg font-semibold">
          Your macros
        </h2>
        {macros.status === "loading" ? (
          <p data-testid="macros-loading" className="text-sm text-fg-muted">
            Opening your macros…
          </p>
        ) : null}
        {macros.status === "error" ? (
          <p role="alert" data-testid="macros-error" className="text-sm text-danger">
            {macros.error ?? "Something went wrong opening your macros."}
          </p>
        ) : null}
        {macros.status === "ready" && macros.macros.length === 0 ? (
          <p data-testid="macros-empty" className="text-sm text-fg-muted">
            No plain macros yet. Build one above — it is saved on this device.
          </p>
        ) : null}
        {macros.status === "ready" && macros.macros.length > 0 ? (
          <ul data-testid="macro-list" className="flex flex-col gap-2">
            {macros.macros.map((macro) => (
              <li
                key={macro.id}
                data-testid="macro-row"
                data-macro-id={macro.id}
                className="flex items-start justify-between gap-3 rounded-md border border-line bg-surface p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{macro.name}</p>
                  <p className="text-xs text-fg-muted">{SCOPE_LABEL[macro.scope]}</p>
                  <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words font-mono text-xs text-fg-muted">
                    {macro.body}
                  </pre>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    data-testid="macro-edit"
                    onClick={() => startEdit(macro)}
                    className="rounded-md border border-line px-2 py-1 text-xs text-fg hover:border-accent"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    data-testid="macro-delete"
                    onClick={() => handleDelete(macro)}
                    className="rounded-md border border-line px-2 py-1 text-xs text-danger hover:border-danger"
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </main>
  );
}
