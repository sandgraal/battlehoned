"use client";

import { CopyButton } from "@/components/character/CopyButton";
import type { ShellForms } from "@/lib/shellquote";

import { useShell } from "./ShellSwitch";

/**
 * A command and its Copy button, in the form for the shell the page's switch
 * names (`useShell`). A refused form is shown and never copied.
 */
export function ShellCopyLine({
  forms,
  codeTestId,
  copyTestId,
}: {
  forms: ShellForms;
  codeTestId?: string;
  copyTestId?: string;
}) {
  const shell = useShell();
  const form = forms[shell];
  return (
    <>
      <code className="mono" data-testid={codeTestId} data-shell={shell}>
        {form.shown}
      </code>
      <CopyButton text={form.text} label="Copy" testId={copyTestId} refused={form.refused} />
    </>
  );
}
