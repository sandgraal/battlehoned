"use client";

import { useRef, useState } from "react";

import styles from "./addons.module.css";

/**
 * One local command, with a Copy button. The site never runs it: the player
 * copies it into a terminal on their own computer (ADR-0050 decision 9).
 */
export function CopyCommand({ command, label }: { command: string; label: string }) {
  const code = useRef<HTMLElement>(null);
  const [said, setSaid] = useState("");

  function selectIt() {
    const node = code.current;
    const selection = typeof window === "undefined" ? null : window.getSelection();
    if (!node || !selection) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setSaid("Copied");
    } catch {
      // No clipboard (an insecure page, or refused): select it to copy by hand.
      selectIt();
      setSaid("Selected: press Ctrl+C or ⌘C");
    }
    window.setTimeout(() => {
      setSaid("");
    }, 2500);
  }

  return (
    <div className={styles.cmd} data-testid="local-command">
      <code ref={code} className={styles.cmdText}>
        <span className={styles.cmdPrompt} aria-hidden="true">
          ${" "}
        </span>
        {command}
      </code>
      <button
        type="button"
        className={styles.copy}
        onClick={() => void copy()}
        aria-label={`Copy the command: ${label}`}
      >
        {said === "Copied" ? "Copied" : "Copy"}
      </button>
      <span className={styles.copySaid} role="status" aria-live="polite">
        {said && said !== "Copied" ? said : ""}
      </span>
    </div>
  );
}
