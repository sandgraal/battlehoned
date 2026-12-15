"use client";

import { useRef, useState } from "react";

import { useShell } from "@/components/shell/ShellSwitch";

import styles from "./addons.module.css";

/**
 * One local command, with a Copy button. The site never runs it: the player
 * copies it into a terminal on their own computer (ADR-0050 decision 9). It
 * shows the form for the shell the page's switch names (`useShell`); the
 * POSIX form when no PowerShell form is given.
 */
export function CopyCommand({
  command: posixCommand,
  label,
  refused: posixRefused,
  powershell,
  powershellRefused,
}: {
  command: string;
  label: string;
  refused?: string;
  powershell?: string;
  powershellRefused?: string;
}) {
  const shell = useShell();
  const ps = shell === "powershell" && powershell !== undefined;
  const command = ps ? powershell : posixCommand;
  const refused = ps ? powershellRefused : posixRefused;
  // The command alone, without the prompt: a hand copy of `PS> uv …` pasted
  // into PowerShell would run `ps` and redirect into a file named `uv`.
  const text = useRef<HTMLSpanElement>(null);
  const [said, setSaid] = useState("");

  function selectIt() {
    const node = text.current;
    const selection =
      typeof window === "undefined" ? null : window.getSelection();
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

  if (refused) {
    // A command holding an unsafe character is shown escaped, to read, and
    // never offered to copy: a terminal would act on the character.
    return (
      <div
        className={styles.cmdRefusedBox}
        data-testid="local-command"
        data-refused="true"
        data-shell={ps ? "powershell" : "posix"}
      >
        <div className={`${styles.cmd} ${styles.cmdRefused}`}>
          <code className={styles.cmdText}>{command}</code>
          <button
            type="button"
            className={styles.copy}
            disabled
            aria-label={`No copy: ${label}`}
          >
            No copy
          </button>
        </div>
        <span className={styles.refusedWhy}>{refused}</span>
      </div>
    );
  }
  return (
    <div
      className={styles.cmd}
      data-testid="local-command"
      data-shell={ps ? "powershell" : "posix"}
    >
      <code className={styles.cmdText}>
        <span className={styles.cmdPrompt} aria-hidden="true">
          {ps ? "PS> " : "$ "}
        </span>
        <span ref={text} data-testid="local-command-text">
          {command}
        </span>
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
