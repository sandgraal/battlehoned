"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import {
  FIRST_SEND,
  TABLES_WHAT,
  addonWords,
  notSent,
  scopeWords,
  sendWords,
  tablesWords,
  type SyncScope,
} from "@/lib/syncwords";

import { useComputer } from "./ComputerContext";
import { InTerminal } from "./InTerminal";
import { LAB_ADDON_HREF } from "./LabAddonLink";
import { LocalCommand } from "./LocalCommand";
import { SetupNote } from "./SetupNote";

/**
 * An empty state fed by sync: what is missing, at most one button, and,
 * closed, the commands. A player with no computer set up gets the button that
 * sets one up; one whose computer sends gets no button, and a link to the
 * addon's install where the report is built from what it records. `character` is the folder the page
 * knows (else the command says NAME).
 */
export function SyncSteps({
  scope,
  what,
  character = null,
  tables = false,
  addon = false,
  testId,
  children,
}: {
  scope: SyncScope;
  /** What is missing, in a player's words: see `notSent`. */
  what: string;
  character?: string | null;
  /** The report is built from game tables: add the one download first. */
  tables?: boolean;
  /** The report is built from what the addon records. */
  addon?: boolean;
  /** A name for the sentence itself, where a page's tests need one. */
  testId?: string;
  /** Commands of the section's own, shown first; the first of them has the system switch. */
  children?: ReactNode;
}) {
  const computer = useComputer();
  const says = <span data-testid={testId}>{notSent(what, scope, computer, addon)}</span>;
  return (
    <div className="sync-steps" data-testid="sync-steps" data-scope={scope}>
      {computer === "sends" ? (
        <div className="setup-note" data-testid="sent-note">
          <p>{says}</p>
          {addon && scope !== "crew" ? (
            <p className="small">
              No addon yet?{" "}
              <Link href={LAB_ADDON_HREF} data-testid="addon-link">
                Install it
              </Link>
            </p>
          ) : null}
        </div>
      ) : (
        <SetupNote adds={says} />
      )}
      <InTerminal>
        {children}
        <p className="small">
          Turn it on for {character ? "this character" : "your character (replace NAME with its folder name)"}, then send:
        </p>
        <LocalCommand words={scopeWords(scope, character)} label="Turn it on" switcher={!children} />
        {tables ? (
          <>
            <p className="small">{TABLES_WHAT}</p>
            <LocalCommand words={tablesWords(character)} label="Run it once" switcher={false} />
          </>
        ) : null}
        {addon ? (
          <>
            <p className="small">It also needs the Battlehoned addon in your game. Setup installs it; by hand:</p>
            <LocalCommand words={addonWords()} label="Install the addon" switcher={false} />
          </>
        ) : null}
        <LocalCommand words={sendWords()} label="Send" switcher={false} />
        <p className="muted small">{FIRST_SEND}</p>
      </InTerminal>
    </div>
  );
}
