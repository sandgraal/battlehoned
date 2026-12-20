"use client";

import { useId, useState } from "react";

import type { ImportCreationResult } from "@/lib/workspace/use-workspace";

export interface ImportBoxProps {
  /**
   * Decode + store the pasted string. Resolves to the new creation or a
   * categorised failure; the box never decodes or writes itself.
   */
  onImport(raw: string): Promise<ImportCreationResult>;
}

type Feedback =
  | { kind: "success"; name: string; findingCount: number }
  | { kind: "error"; message: string; needsAttention: boolean };

/**
 * The import box (M2-04): paste any supported GSE export — a `!GSE3!` sequence,
 * collection, variable or macro, or a legacy pre-3.2.28 string — and it becomes
 * a new creation with its first immutable revision.
 *
 * Import is untrusted input: the string is only ever handed to `@gse/core` to
 * decode, never run or fetched. A string we cannot read is surfaced (and, when
 * it looks like a real in-game export, flagged to report) rather than silently
 * dropped or "fixed".
 */
export function ImportBox({ onImport }: ImportBoxProps) {
  const textId = useId();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const canSubmit = text.trim().length > 0 && !busy;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await onImport(text);
      if (result.ok) {
        setFeedback({
          kind: "success",
          name: result.creation.name,
          findingCount: result.findingCount,
        });
        setText("");
      } else {
        setFeedback({
          kind: "error",
          message: result.message,
          needsAttention: result.needsAttention,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      data-testid="import-form"
      onSubmit={handleSubmit}
      className="flex flex-col gap-3 rounded-md border border-line bg-surface p-4"
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={textId} className="text-sm font-medium">
          Import from GSE
        </label>
        <p className="text-xs text-fg-muted">
          Paste any GSE export — a sequence, collection, variable or macro, or an older pre-3.2.28
          string. It becomes a new creation you can edit, validate and re-export. Your string is
          only decoded; it is never run.
        </p>
        <textarea
          id={textId}
          data-testid="import-input"
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={3}
          spellCheck={false}
          placeholder="!GSE3!…"
          className="mt-1 rounded-md border border-line bg-background px-3 py-2 font-mono text-xs text-fg placeholder:text-fg-muted"
        />
      </div>

      {feedback?.kind === "success" ? (
        <p
          role="status"
          data-testid="import-success"
          className="rounded-md border border-line bg-background p-3 text-sm text-fg"
        >
          Imported “{feedback.name}”.
          {feedback.findingCount > 0
            ? ` ${feedback.findingCount} note${feedback.findingCount === 1 ? "" : "s"} from decoding — open it to review.`
            : ""}
        </p>
      ) : null}

      {feedback?.kind === "error" ? (
        <p
          role="alert"
          data-testid="import-error"
          className="rounded-md border border-danger bg-background p-3 text-sm text-danger"
        >
          {feedback.message}
          {feedback.needsAttention ? (
            <span className="mt-1 block text-xs text-fg-muted">
              Nothing was imported and your string was not changed.
            </span>
          ) : null}
        </p>
      ) : null}

      <button
        type="submit"
        data-testid="import-submit"
        disabled={!canSubmit}
        className="self-start rounded-md bg-accent px-4 py-2 text-sm font-semibold text-background disabled:cursor-not-allowed disabled:opacity-50"
      >
        Import
      </button>
    </form>
  );
}
