"use client";

import { useState } from "react";

/** Copies `text` to the clipboard and says so; nothing leaves the page. */
export function CopyButton({ text, label = "Copy", testId }: { text: string; label?: string; testId?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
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
