"use client";

import { useState } from "react";

import { copySafe, unsafeCodes } from "@/lib/safetext";

/**
 * Copies `text` to the clipboard and says so; nothing leaves the page. A
 * text holding a control, format or separator character (U+202E, a bell, a
 * carriage return; a line feed only where `allowNewlines` is set) is never
 * copied: the button is disabled and says why, so a paste cannot carry
 * anything the page did not show. A caller may also refuse a text for its
 * own reason (`refused`: a command PowerShell would misread); the button is
 * then disabled the same way and says that reason.
 */
export function CopyButton({
  text,
  label = "Copy",
  testId,
  allowNewlines = false,
  refused,
}: {
  text: string;
  label?: string;
  testId?: string;
  allowNewlines?: boolean;
  refused?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const safe = copySafe(text, { allowNewlines });
  if (!safe) {
    const codes = unsafeCodes(text, { allowNewlines }).join(", ");
    return (
      <span className="copy-refused" data-testid={testId ? `${testId}-refused` : undefined}>
        <button type="button" className="button copy-button" disabled data-testid={testId}>
          {label}
        </button>
        <span className="small warn">
          Not copied: the text holds characters that are shown, not applied ({codes}).
        </span>
      </span>
    );
  }
  if (refused) {
    return (
      <span className="copy-refused" data-testid={testId ? `${testId}-refused` : undefined}>
        <button type="button" className="button copy-button" disabled data-testid={testId}>
          {label}
        </button>
        <span className="small warn">Not copied: {refused}</span>
      </span>
    );
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.setTimeout(() => {
      setState("idle");
    }, 2200);
  }
  return (
    <button
      type="button"
      className="button copy-button"
      data-testid={testId}
      onClick={() => {
        void copy();
      }}
    >
      <span aria-live="polite">
        {state === "copied" ? "Copied" : state === "failed" ? "Select and copy it" : label}
      </span>
    </button>
  );
}
