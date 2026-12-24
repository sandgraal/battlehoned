"use client";

import Link from "next/link";

import { BATTLEHONED } from "@/lib/command";
import { useMemo, useState, type ReactNode } from "react";

import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import { ShellCopyLine } from "@/components/shell/ShellCopy";
import { ShellSwitch } from "@/components/shell/ShellSwitch";
import { InTerminal } from "@/components/ui/InTerminal";
import { LocalCommand } from "@/components/ui/LocalCommand";
import { PlanAction } from "@/components/ui/PlanAction";
import { planKey } from "@/components/addons/actionPlans";
import { usePlanSetup } from "@/components/PlanSetup";
import { commandForms } from "@/lib/shellquote";

import {
  MAX_LISTING_CHARS,
  MAX_RESTORE_PATHS,
  MAX_SNAP_MESSAGE,
  listingSaid,
  readListing,
  restorePlan,
  snapCreatePlan,
  undoPlan,
  type Listing,
} from "./backupPlans";
import { backupLabel, changeWords } from "./changeNames";
import { useBackupNames } from "./when";

export interface SnapshotChoice {
  id: string;
  label: string;
  created: string | null;
}

/** Take a backup now: a `snap_create` plan, with the note and the screenshots choice. */
export function TakeBackup() {
  const setup = usePlanSetup();
  const [message, setMessage] = useState("");
  const [screenshots, setScreenshots] = useState(false);
  const plan = snapCreatePlan(message.trim(), screenshots);
  const words = [
    ...BATTLEHONED,
    "snap",
    "create",
    ...(message.trim() ? [`--message=${message.trim()}`] : []),
    ...(screenshots ? ["--screenshots"] : []),
  ];
  return (
    <section
      className="panel"
      aria-labelledby="take-title"
      data-testid="take-backup"
    >
      <h2 id="take-title">Take a backup now</h2>
      {setup.kind === "on" ? null : (
        <p className="small" data-testid="take-needs">
          <Link href="/me#setup">Sign in and set up your computer</Link> to back up from here.
        </p>
      )}
      {setup.kind !== "on" ? null : (
        <>
      <label className="small">
        A note for it (optional){" "}
        <input
          type="text"
          value={message}
          maxLength={MAX_SNAP_MESSAGE}
          data-testid="take-message"
          onChange={(e) => {
            setMessage(e.target.value);
          }}
        />
      </label>{" "}
      <label className="small">
        <input
          type="checkbox"
          checked={screenshots}
          data-testid="take-screenshots"
          onChange={(e) => {
            setScreenshots(e.target.checked);
          }}
        />{" "}
        Keep the Screenshots folder too
      </label>
        </>
      )}
      {setup.kind !== "on" ? null : plan === null ? (
        <p className="small" role="alert" data-testid="take-bad">
          A note cannot start with profile: or deleted-profile:, which belong to
          saved profiles.
        </p>
      ) : (
        <div className="plan-action" data-testid="plan-action">
          <ApplyOnMyPc key={planKey(plan)} setup={setup} plan={plan} label="Back up now" />
        </div>
      )}
      {/* The page's one operating-system switch is here; the choice holds for every command on it. */}
      <InTerminal>
        <ShellSwitch />
        {plan === null ? null : <LocalCommand words={words} label="Back up now" switcher={false} />}
        {setup.kind === "on" ? (
          <>
            <p className="small muted">The app not running? Start it:</p>
            <LocalCommand words={[...BATTLEHONED, "companion"]} label="Start the app" switcher={false} />
            <p className="small muted">Or do what you have pressed here once, without it:</p>
            <LocalCommand words={[...BATTLEHONED, "sync", "apply"]} label="Apply once" switcher={false} />
          </>
        ) : null}
      </InTerminal>
    </section>
  );
}

/** Undo the last change battlehoned made, when the doctor report names it. */
export function UndoLast({
  last,
  undone = null,
  newer = null,
  history = null,
}: {
  last: { id: string; label: string; state: string } | null;
  /** When `last` was undone, after the report naming it was sent. */
  undone?: ReactNode;
  /** When a later change from this site was applied, so `last` is not the last one. */
  newer?: ReactNode;
  /** The changes made so far, in a sentence; all there is to say when none can be named. */
  history?: ReactNode;
}) {
  const setup = usePlanSetup();
  const plan = last ? undoPlan(last.id) : null;
  const command = (body: object | null, words: string[]) => (
    <PlanAction
      kind="undo"
      body={body}
      words={words}
      label="Undo the last change"
      setup={setup}
      inTerminal
      switcher={false}
    />
  );
  // What this section says, and the command that goes with it.
  let undoSays: ReactNode = null;
  let undoCommand: ReactNode = null;
  const words = last ? changeWords(last.label) : null;
  if (last && undone !== null) {
    undoSays = (
      <p className="small" data-testid="undo-done">
        {words ? (
          <>
            The change (<strong>{words}</strong>)
          </>
        ) : (
          "That change"
        )}{" "}
        was undone on your computer {undone}. There is nothing to undo from here until the app sends your reports again.
      </p>
    );
  } else if (newer !== null) {
    undoSays = (
      <p className="small" data-testid="undo-newer">
        A newer change was made from this site {newer}. You can undo it here once the app has sent your reports again.
      </p>
    );
    undoCommand = command(null, [...BATTLEHONED, "undo"]);
  } else if (last && plan) {
    undoSays = (
      <p className="small">
        {words ? (
          <>
            The last change was <strong>{words}</strong> ({last.state}).
          </>
        ) : (
          `The last change battlehoned made is ${last.state}.`
        )}{" "}
        If a newer change is made before your computer gets to this, nothing is undone.
      </p>
    );
    undoCommand = command(plan.body, [...BATTLEHONED, "undo", `--expect=${last.id}`]);
  } else {
    undoSays = history ? null : <p className="small muted">Nothing to undo from here: no change is recorded.</p>;
    undoCommand = command(null, [...BATTLEHONED, "undo"]);
  }
  return (
    <section
      className="panel"
      aria-labelledby="undo-title"
      data-testid="undo-last"
    >
      <h2 id="undo-title">Undo the last change</h2>
      {undoSays}
      {last?.label && newer === null ? (
        <details className="explain" data-testid="undo-details">
          <summary>Details</summary>
          <p className="small muted">
            Saved as <span className="mono">{last.label}</span>
          </p>
        </details>
      ) : null}
      {history}
      {/* The command comes last in the section; an undo just applied leaves none to offer. */}
      {undoCommand}
    </section>
  );
}

/**
 * Some files of a snapshot, picked from its own listing. All of a snapshot is
 * the Restore button on its own row, so this form never builds that plan.
 */
export function RestoreForm({ snapshots }: { snapshots: SnapshotChoice[] }) {
  const setup = usePlanSetup();
  const names = useBackupNames(snapshots);
  const [id, setId] = useState("");
  const [text, setText] = useState("");
  const [filter, setFilter] = useState("");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const read = useMemo(
    () => (id && text.trim() ? readListing(text, id) : null),
    [id, text],
  );
  const listing: Listing | null = read?.ok ? read.listing : null;
  const picked = listing ? listing.paths.filter((p) => chosen.has(p)) : [];
  const plan = id ? restorePlan(id, listing, picked) : null;
  const words = id
    ? [
        ...BATTLEHONED,
        "snap",
        "restore",
        ...picked.map((p) => `--paths=${p}`),
        "--",
        id,
      ]
    : [];
  const shown = listing
    ? listing.paths
        .filter((p) => p.toLowerCase().includes(filter.toLowerCase()))
        .slice(0, 200)
    : [];
  const toggle = (p: string) => {
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else if (next.size < MAX_RESTORE_PATHS) next.add(p);
      return next;
    });
  };
  return (
    <section
      className="panel"
      aria-labelledby="restore-title"
      data-testid="restore-form"
    >
      <h2 id="restore-title">Restore some files</h2>
      {snapshots.length === 0 ? (
        <p className="muted">No backups to restore from.</p>
      ) : (
        <>
          <label className="small">
            Backup{" "}
            <select
              value={id}
              data-testid="restore-snapshot"
              onChange={(e) => {
                setId(e.target.value);
                setText("");
                setChosen(new Set());
              }}
            >
              <option value="">Choose one</option>
              {snapshots.map((s, i) => (
                <option key={s.id} value={s.id}>
                  {s.label ? `${names[i]?.date ?? ""} ${backupLabel(s.label)}` : names[i]?.name}
                </option>
              ))}
            </select>
          </label>
          {id ? (
            <>
              <div data-testid="restore-paths">
                <p className="small muted">
                  This site does not hold the list of files in a backup. Print it on your computer (see &quot;In a
                  terminal&quot; below) and paste it here.
                </p>
                <textarea
                  rows={4}
                  value={text}
                  spellCheck={false}
                  maxLength={MAX_LISTING_CHARS}
                  data-testid="restore-listing"
                  aria-label="The backup's list of files"
                  onChange={(e) => {
                    setText(e.target.value);
                    setChosen(new Set());
                  }}
                />
                {read && !read.ok ? (
                  <p
                    className="small"
                    role="alert"
                    data-testid="restore-listing-bad"
                  >
                    {read.why}
                  </p>
                ) : null}
                {listing ? (
                  <>
                    <p
                      className="small muted"
                      data-testid="restore-listing-said"
                    >
                      {listingSaid(listing)} Pick at most {MAX_RESTORE_PATHS}. {picked.length}{" "}
                      picked.
                    </p>
                    <input
                      type="search"
                      value={filter}
                      placeholder="Filter the list"
                      aria-label="Filter the list"
                      data-testid="restore-filter"
                      onChange={(e) => {
                        setFilter(e.target.value);
                      }}
                    />
                    <ul className="small" data-testid="restore-path-list">
                      {shown.map((p) => (
                        <li key={p}>
                          <label>
                            <input
                              type="checkbox"
                              checked={chosen.has(p)}
                              data-testid="restore-path"
                              onChange={() => {
                                toggle(p);
                              }}
                            />{" "}
                            <span className="mono">{p}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </div>
              {plan ? (
                <div className="plan-action" data-testid="plan-action">
                  <ApplyOnMyPc key={planKey(plan)} setup={setup} plan={plan} label="Restore" />
                </div>
              ) : (
                <p className="small muted" data-testid="restore-pick">
                  Pick at least one file from the list.
                </p>
              )}
              <InTerminal>
                <p className="small muted">Print the list of files, then paste it above:</p>
                <div className="snap-cmd">
                  <ShellCopyLine forms={commandForms([...BATTLEHONED, "snap", "show", "--json", "--", id])} />
                </div>
                {plan ? (
                  <>
                    <p className="small muted">Put back the picked files:</p>
                    <LocalCommand words={words} label="Restore" switcher={false} />
                  </>
                ) : null}
              </InTerminal>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
