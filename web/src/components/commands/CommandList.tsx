"use client";

import Link from "next/link";
import { useState } from "react";

import { commandHref } from "@/lib/cliform";

import styles from "./commands.module.css";
import { Help } from "./Help";

export interface CommandEntry {
  command: string;
  summary: string;
  command_line_only: string | null;
}

/** Every command, grouped by its first word, narrowed by what is typed. */
export function CommandList({ commands }: { commands: readonly CommandEntry[] }) {
  const [wanted, setWanted] = useState("");
  const words = wanted.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = commands.filter((c) => {
    const text = `${c.command} ${c.summary}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  // A command with no group of its own (doctor, undo) goes under "General".
  const grouped = new Set(commands.filter((c) => c.command.includes(" ")).map((c) => c.command.split(" ")[0] ?? ""));
  const groups = new Map<string, CommandEntry[]>();
  for (const c of shown) {
    const first = c.command.split(" ")[0] ?? "";
    const group = grouped.has(first) ? first : "General";
    groups.set(group, [...(groups.get(group) ?? []), c]);
  }
  return (
    <>
      <div className={styles.field}>
        <label htmlFor="command-filter">Find a command</label>
        <input
          id="command-filter"
          type="search"
          value={wanted}
          autoComplete="off"
          onChange={(e) => {
            setWanted(e.target.value);
          }}
        />
        <p className="small muted" role="status">
          {shown.length} of {commands.length} commands
        </p>
      </div>
      {[...groups].map(([group, entries]) => (
        <section key={group} className="panel" aria-label={group}>
          <h2>{group}</h2>
          <ul className={styles.list}>
            {entries.map((c) => (
              <li key={c.command} data-testid="command-entry">
                <Link href={commandHref(c.command)} prefetch={false}>
                  <code>{c.command}</code>
                </Link>
                <p className="small muted">
                  <Help text={c.summary} />
                </p>
                {c.command_line_only ? <p className="small">Command line only: {c.command_line_only}.</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
