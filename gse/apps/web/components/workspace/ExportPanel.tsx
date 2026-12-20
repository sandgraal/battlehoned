"use client";

import { useEffect, useMemo, useState } from "react";

import type { GseObject } from "@gse/core";

import { buildFileArtifact, buildPackArtifact } from "@/lib/io/export-artifacts";
import { downloadInBrowser, type DownloadFile } from "@/lib/io/download";
import {
  buildExport,
  totalStepCount,
  type ExportOutcome,
  type ExportSuccess,
} from "@/lib/io/export-gse";

export interface ExportPanelProps {
  creationName: string;
  /** Load the creation's latest revision body, or `null` if it has none yet. */
  load(): Promise<GseObject | null>;
  onClose(): void;
  /** Test seam: copy handler. Defaults to the clipboard API. */
  onCopy?(text: string): Promise<void> | void;
  /** Test seam: file-download handler. Defaults to a browser object-URL download. */
  onDownload?(file: DownloadFile): void;
}

type LoadState =
  { status: "loading" } | { status: "empty" } | { status: "ready"; outcome: ExportOutcome };

async function copyToClipboard(text: string): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.clipboard) {
    await navigator.clipboard.writeText(text);
  }
}

/**
 * The export panel (M2-04): a creation's latest revision → its `!GSE3!` import
 * string, with a human-readable wrapper, an activation guide, its length
 * against Discord's limits, and a copy button that stays disabled while any
 * validation error exists.
 *
 * All GSE logic — encoding, validation, the length numbers — comes from
 * `@gse/core` via `buildExport`; this component only lays it out. Only `!GSE3!`
 * is ever produced (never `!GSE3!+`, never a `Checksum`, never a legacy
 * string), and the copy path is gated on the validator so a player can never
 * copy a macro GSE would reject.
 */
export function ExportPanel({ creationName, load, onClose, onCopy, onDownload }: ExportPanelProps) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const body = await load();
      if (cancelled) return;
      if (!body) {
        setState({ status: "empty" });
        return;
      }
      setState({ status: "ready", outcome: buildExport(body) });
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const copy = onCopy ?? copyToClipboard;
  const download = onDownload ?? downloadInBrowser;

  const stepCount = useMemo(() => {
    if (state.status === "ready" && state.outcome.ok) {
      return totalStepCount(state.outcome.report);
    }
    return 0;
  }, [state]);

  async function handleCopy(text: string) {
    await copy(text);
    setCopied(true);
  }

  return (
    <section data-testid="export-panel" aria-labelledby="export-heading" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 id="export-heading" className="text-lg font-semibold">
          Export “{creationName}”
        </h2>
        <button type="button" onClick={onClose} className="text-xs text-fg-muted hover:text-fg">
          Close
        </button>
      </div>

      {state.status === "loading" ? (
        <p data-testid="export-loading" className="text-sm text-fg-muted">
          Preparing the export…
        </p>
      ) : null}

      {state.status === "empty" ? (
        <p
          data-testid="export-empty"
          className="rounded-md border border-line bg-surface p-4 text-sm text-fg-muted"
        >
          This creation has no saved revision yet — build and save it first, then export.
        </p>
      ) : null}

      {state.status === "ready" && !state.outcome.ok ? (
        <p
          role="alert"
          data-testid="export-failure"
          className="rounded-md border border-danger bg-surface p-4 text-sm text-danger"
        >
          {state.outcome.message}
        </p>
      ) : null}

      {state.status === "ready" && state.outcome.ok ? (
        <ExportBody
          creationName={creationName}
          outcome={state.outcome}
          stepCount={stepCount}
          copied={copied}
          onCopy={handleCopy}
          onDownload={download}
        />
      ) : null}
    </section>
  );
}

function ExportBody({
  creationName,
  outcome,
  stepCount,
  copied,
  onCopy,
  onDownload,
}: {
  creationName: string;
  outcome: ExportSuccess;
  stepCount: number;
  copied: boolean;
  onCopy(text: string): Promise<void>;
  onDownload(file: DownloadFile): void;
}) {
  const { encoded, discord, wrapper, activationSteps, report, blocked } = outcome;
  const [downloadError, setDownloadError] = useState<string | null>(null);

  function handleFileDownload() {
    setDownloadError(null);
    onDownload(buildFileArtifact(creationName, outcome));
  }

  function handlePackDownload() {
    setDownloadError(null);
    try {
      onDownload(buildPackArtifact(creationName, outcome));
    } catch (cause) {
      setDownloadError(
        cause instanceof Error
          ? `Could not build the addon pack: ${cause.message}`
          : "Could not build the addon pack.",
      );
    }
  }

  return (
    <div className="space-y-4">
      <div
        data-testid="export-wrapper"
        className="rounded-md border border-line bg-surface p-4 text-sm text-fg"
      >
        {wrapper.map((line, i) => (
          <p key={i} className={i === 0 ? "font-medium" : "text-fg-muted"}>
            {line}
          </p>
        ))}
        {stepCount > 0 ? (
          <p data-testid="export-step-count" className="mt-2 text-xs text-fg-muted">
            Compiles to {stepCount} step{stepCount === 1 ? "" : "s"} — past 255 the macro fails to
            compile in game with a Lua error the player cannot read, which is worse than no macro.
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <label htmlFor="export-string" className="text-sm font-medium">
          Import string
        </label>
        <textarea
          id="export-string"
          data-testid="export-string"
          readOnly
          value={encoded}
          rows={4}
          spellCheck={false}
          className="w-full rounded-md border border-line bg-background px-3 py-2 font-mono text-xs text-fg"
        />
        <p data-testid="export-length" className="text-xs text-fg-muted">
          {discord.length.toLocaleString()} characters.{" "}
          {discord.overNitro
            ? `Over Discord's ${discord.nitroLimit.toLocaleString()}-character Nitro limit — share it as a file or an addon pack instead of a message.`
            : discord.overLimit
              ? `Over Discord's ${discord.limit.toLocaleString()}-character limit; fits a ${discord.nitroLimit.toLocaleString()}-character Nitro message.`
              : `Fits Discord's ${discord.limit.toLocaleString()}-character limit.`}
        </p>
      </div>

      {blocked ? (
        <p
          role="alert"
          data-testid="export-blocked"
          className="rounded-md border border-danger bg-surface p-3 text-sm text-danger"
        >
          This creation has {report.errors.length} validation error
          {report.errors.length === 1 ? "" : "s"}. Copy is disabled until they are fixed — a macro
          GSE rejects is worse than none.
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <button
          type="button"
          data-testid="export-copy"
          disabled={blocked}
          onClick={() => onCopy(encoded)}
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-background disabled:cursor-not-allowed disabled:opacity-50"
        >
          Copy import string
        </button>
        {copied && !blocked ? (
          <span data-testid="export-copied" className="text-xs text-fg-muted">
            Copied.
          </span>
        ) : null}
      </div>

      <div data-testid="export-downloads" className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-testid="export-download-file"
            disabled={blocked}
            onClick={handleFileDownload}
            className="rounded-md border border-line bg-background px-4 py-2 text-sm font-semibold text-fg hover:border-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            Download as a file
          </button>
          <button
            type="button"
            data-testid="export-download-pack"
            disabled={blocked}
            onClick={handlePackDownload}
            className="rounded-md border border-line bg-background px-4 py-2 text-sm font-semibold text-fg hover:border-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            Download addon pack
          </button>
        </div>
        <p data-testid="export-download-help" className="text-xs text-fg-muted">
          {discord.overNitro
            ? "Too long to paste in a Discord message — send the file, or the addon pack a friend drops into their AddOns folder."
            : "Save the import string as a file, or an addon pack that registers this creation into GSE on load."}
        </p>
        {downloadError ? (
          <p
            role="alert"
            data-testid="export-download-error"
            className="rounded-md border border-danger bg-surface p-3 text-sm text-danger"
          >
            {downloadError}
          </p>
        ) : null}
      </div>

      <div data-testid="export-activation" className="rounded-md border border-line bg-surface p-4">
        <h3 className="text-sm font-medium">Activate it in game</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-fg-muted">
          {activationSteps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      </div>
    </div>
  );
}
