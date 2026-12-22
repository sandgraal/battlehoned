import type { Metadata } from "next";

import { CommandList } from "@/components/commands/CommandList";
import { COMMANDS } from "@/lib/cliform";

export const metadata: Metadata = { title: "Commands" };

export default function CommandsPage() {
  const commands = COMMANDS.map((c) => ({
    command: c.command,
    summary: c.help[0] ?? "",
    command_line_only: c.command_line_only,
  }));
  return (
    <>
      <h1>Commands</h1>
      <p>
        Every battlehoned command. Pick one, fill it in and copy the line into a terminal on your own computer. This page
        runs nothing and sends nothing you type.
      </p>
      <CommandList commands={commands} />
    </>
  );
}
