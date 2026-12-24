"use client";

import { CopyCommand } from "@/components/addons/CopyCommand";
import { ShellSwitch } from "@/components/shell/ShellSwitch";
import { commandForms } from "@/lib/shellquote";

/**
 * One command for the player's own computer, as words: quoted for the shell
 * the switch names, with a Copy button. The site never runs it.
 */
export function LocalCommand({
  words,
  label,
  switcher = true,
}: {
  words: readonly string[];
  label: string;
  /** False where a command above already has the operating-system switch. */
  switcher?: boolean;
}) {
  const forms = commandForms(words);
  return (
    <div className="local-command">
      {switcher ? <ShellSwitch /> : null}
      <CopyCommand
        label={label}
        command={forms.posix.refused ? forms.posix.shown : forms.posix.text}
        refused={forms.posix.refused}
        powershell={forms.powershell.refused ? forms.powershell.shown : forms.powershell.text}
        powershellRefused={forms.powershell.refused}
      />
    </div>
  );
}
