"use client";

import { useId, useState } from "react";

import type { CreationKind } from "@/lib/store";
import { CREATION_KINDS, KIND_META } from "@/lib/workspace/kinds";

export interface CreateCreationFormProps {
  onCreate(input: { kind: CreationKind; name: string }): Promise<unknown> | void;
}

/**
 * Create a new sequence, collection, variable or macro. The name is required
 * (the submit button stays disabled until it is non-empty); the kind decides
 * which tree group the creation lands in. The block editor that fills in a
 * creation's body arrives in M2-03 — this only makes the row.
 */
export function CreateCreationForm({ onCreate }: CreateCreationFormProps) {
  const nameId = useId();
  const kindId = useId();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<CreationKind>("sequence");
  const [busy, setBusy] = useState(false);

  const trimmed = name.trim();
  const canSubmit = trimmed.length > 0 && !busy;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    try {
      await onCreate({ kind, name: trimmed });
      setName("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      data-testid="create-form"
      onSubmit={handleSubmit}
      className="flex flex-col gap-3 rounded-md border border-line bg-surface p-4 sm:flex-row sm:items-end"
    >
      <div className="flex flex-1 flex-col gap-1">
        <label htmlFor={nameId} className="text-sm font-medium">
          Name
        </label>
        <input
          id={nameId}
          data-testid="create-name"
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. Ret single-target"
          autoComplete="off"
          className="rounded-md border border-line bg-background px-3 py-2 text-sm text-fg placeholder:text-fg-muted"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={kindId} className="text-sm font-medium">
          Type
        </label>
        <select
          id={kindId}
          data-testid="create-kind"
          value={kind}
          onChange={(event) => setKind(event.target.value as CreationKind)}
          className="rounded-md border border-line bg-background px-3 py-2 text-sm text-fg"
        >
          {CREATION_KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_META[k].singular}
            </option>
          ))}
        </select>
      </div>
      <button
        type="submit"
        data-testid="create-submit"
        disabled={!canSubmit}
        className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-background disabled:cursor-not-allowed disabled:opacity-50"
      >
        Create
      </button>
    </form>
  );
}
