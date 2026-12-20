"use client";

import type { Sequence } from "@gse/core";

import { getVersion } from "@/lib/editor/sequence-model";

/**
 * The version tabs (`docs/GLOSSARY.md`: a "Version" is a macro variant inside a
 * Sequence, not a release). Each tab is addressed by its integer `Versions` key,
 * which is shown on the tab and never renumbered when another version is added
 * or removed — the sparse integer-keyed map is preserved (AGENTS.md, "Integer
 * keys stay integers").
 */
export interface VersionTabsProps {
  body: Sequence;
  versionKeys: number[];
  activeVersionKey: number;
  stepCountFor(key: number): number | undefined;
  onSelect(key: number): void;
  onAdd(): void;
  onRemove(key: number): void;
}

export function VersionTabs({
  body,
  versionKeys,
  activeVersionKey,
  stepCountFor,
  onSelect,
  onAdd,
  onRemove,
}: VersionTabsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Versions">
      {versionKeys.map((key) => {
        const version = getVersion(body, key);
        const label = version?.Label?.trim() || `Version ${key}`;
        const steps = stepCountFor(key);
        const active = key === activeVersionKey;
        return (
          <div
            key={key}
            data-testid="version-tab"
            data-version-key={key}
            data-active={active}
            className={`flex items-center gap-1 rounded-md border px-1 ${
              active ? "border-accent bg-surface-raised" : "border-line"
            }`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelect(key)}
              className="px-2 py-1 text-sm text-fg"
            >
              <span className="font-mono text-xs text-fg-muted">[{key}]</span> {label}
              {steps !== undefined ? (
                <span className="ml-1 text-xs text-fg-muted">· {steps} steps</span>
              ) : null}
            </button>
            {versionKeys.length > 1 ? (
              <button
                type="button"
                data-testid="remove-version"
                aria-label={`Remove version ${key}`}
                onClick={() => onRemove(key)}
                className="px-1 text-xs text-fg-muted hover:text-danger"
              >
                ×
              </button>
            ) : null}
          </div>
        );
      })}
      <button
        type="button"
        data-testid="add-version"
        onClick={onAdd}
        className="rounded-md border border-line px-2 py-1 text-sm font-semibold text-fg hover:border-accent"
      >
        + Version
      </button>
    </div>
  );
}
