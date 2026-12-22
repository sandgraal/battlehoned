import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CommandForm } from "@/components/commands/CommandForm";
import { Help } from "@/components/commands/Help";
import { findCommand } from "@/lib/cliform";

type Props = { params: Promise<{ command: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = findCommand((await params).command);
  return { title: found ? `battlehoned ${found.command}` : "Commands" };
}

export default async function CommandPage({ params }: Props) {
  const command = findCommand((await params).command);
  if (!command) notFound();
  return (
    <>
      <p className="small">
        <Link href="/commands">All commands</Link>
      </p>
      <h1>battlehoned {command.command}</h1>
      {command.help.map((paragraph, i) => (
        <p key={i}>
          <Help text={paragraph} />
        </p>
      ))}
      {command.asks_first ? <p className="small muted">It asks before it changes files.</p> : null}
      {command.command_line_only ? (
        <div className="empty-report" data-testid="command-line-only">
          <p>Command line only: {command.command_line_only}.</p>
          <p>
            <code>{command.usage}</code>
          </p>
        </div>
      ) : (
        // Keyed: values typed for one command never carry over to the next.
        <CommandForm key={command.command} command={command} />
      )}
    </>
  );
}
