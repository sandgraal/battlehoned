"use client";

import type { Finding } from "@gse/core";

/**
 * Validator findings with their rule ids and fixes (`docs/PRODUCT.md` quality
 * bar: "Errors and warnings with rule ids, block paths, and fixes"). Severity is
 * never carried by colour alone — each finding is labelled `Error` / `Warning`
 * and carries its rule id — so the list stays readable for colour-blind players
 * and screen readers.
 */
export interface FindingListProps {
  findings: Finding[];
  /** Test hook / ARIA grouping id. */
  testId?: string;
}

export function FindingList({ findings, testId }: FindingListProps) {
  if (findings.length === 0) return null;
  return (
    <ul data-testid={testId} className="flex flex-col gap-1">
      {findings.map((finding, index) => {
        const isError = finding.severity === "error";
        return (
          <li
            key={`${finding.ruleId}-${finding.blockPath ?? finding.path ?? index}`}
            data-testid="finding"
            data-rule-id={finding.ruleId}
            data-severity={finding.severity}
            className={`rounded-md border px-2 py-1 text-xs ${
              isError ? "border-danger text-danger" : "border-warning text-warning"
            }`}
          >
            <span className="font-semibold">
              {isError ? "Error" : "Warning"} · {finding.ruleId}
            </span>
            <span className="ml-1 text-fg">{finding.message}</span>
            {finding.fix ? <span className="ml-1 text-fg-muted">Fix: {finding.fix}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
