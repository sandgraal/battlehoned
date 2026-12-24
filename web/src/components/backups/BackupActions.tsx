"use client";

import { BATTLEHONED } from "@/lib/command";
import { useMemo, useState } from "react";

import { PlanAction } from "@/components/ui/PlanAction";
import { planKey } from "@/components/addons/actionPlans";
import { usePlanSetup } from "@/components/PlanSetup";

import {
  MAX_LISTING_CHARS,
  MAX_RESTORE_PATHS,
  MAX_SNAP_MESSAGE,
  readListing,
  restorePlan,
  snapCreatePlan,
  undoPlan,
  type Listing,
} from "./backupPlans";


export interface SnapshotChoice {
  id: string;
  label: string;
  when: string;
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
      {plan === null ? (
        <p className="small" role="alert" data-testid="take-bad">
          A note cannot start with profile: or deleted-profile:, which belong to
          saved profiles.
        </p>
      ) : (
        <PlanAction
          key={planKey(plan)}
          kind="snap_create"
          body={plan.body}
          words={words}
          label="Back up now"
          setup={setup}
        />
      )}
    </section>
  );
}

/** Undo the last change battlehoned made, when the doctor report names it. */
export function UndoLast({
  last,
  undone = null,
  newer = null,
}: {
  last: { id: string; label: string; state: string } | null;
  /** When `last` was undone, after the report naming it was sent. */
  undone?: string | null;
  /** When a later change from this site was applied, so `last` is not the last one. */
  newer?: string | null;
}) {
  const setup = usePlanSetup();
  const plan = last ? undoPlan(last.id) : null;
  return (
    <section
      className="panel"
      aria-labelledby="undo-title"
      data-testid="undo-last"
    >
      <h2 id="undo-title">Undo the last change</h2>
      {last && undone !== null ? (
        <p className="small" data-testid="undo-done">
          The change <strong>{last.label || "unlabelled"}</strong> was undone on your computer {undone}. There is
          nothing to undo from here until the app sends your reports again.
        </p>
      ) : last && newer !== null ? (
        <>
          <p className="small" data-testid="undo-newer">
            A newer change was made from this site {newer}. You can undo it from
            here after the next sync, or now on your computer with the command
            below.
          </p>
          <PlanAction
            kind="undo"
            body={null}
            words={[...BATTLEHONED, "undo"]}
            label="Undo the last change"
            setup={setup}
          />
        </>
      ) : last && plan ? (
        <>
          <p className="small">
            The last change was <strong>{last.label || "unlabelled"}</strong> (
            {last.state}). The plan names it, so if a newer change has been made
            by the time it is applied, nothing is undone.
          </p>
          <PlanAction
            kind="undo"
            body={plan.body}
            words={[...BATTLEHONED, "undo", `--expect=${last.id}`]}
            label="Undo the last change"
            setup={setup}
          />
        </>
      ) : (
        <>
          <p className="small muted">
            No change battlehoned made is recorded in the last sync, so there is
            nothing to name. On your computer:
          </p>
          <PlanAction
            kind="undo"
            body={null}
            words={[...BATTLEHONED, "undo"]}
            label="Undo the last change"
            setup={setup}
          />
        </>
      )}
    </section>
  );
}

/**
 * Some files of a snapshot, picked from its own listing. All of a snapshot is
 * the Restore button on its own row, so this form never builds that plan.
 */
export function RestoreForm({ snapshots }: { snapshots: SnapshotChoice[] }) {
  const setup = usePlanSetup();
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
        <p className="muted">No snapshots to restore from.</p>
      ) : (
        <>
          <label className="small">
            Snapshot{" "}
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
              {snapshots.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.when} {s.label || "No label"}
                </option>
              ))}
            </select>
          </label>
          {id ? (
            <>
              <div data-testid="restore-paths">
                <p className="small muted">
                  The site does not hold a snapshot&apos;s file list. Run{" "}
                  <code>battlehoned snap show --json -- {id}</code> on your
                  computer and paste what it prints; only the paths in that
                  listing can be picked.
                </p>
                <textarea
                  rows={4}
                  value={text}
                  spellCheck={false}
                  maxLength={MAX_LISTING_CHARS}
                  data-testid="restore-listing"
                  aria-label="The snapshot's listing"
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
                      {listing.paths.length} files in the listing
                      {listing.skipped
                        ? `; ${listing.skipped} entries (links or unusable paths) cannot be picked`
                        : ""}
                      . Pick at most {MAX_RESTORE_PATHS}. {picked.length}{" "}
                      picked.
                    </p>
                    <input
                      type="search"
                      value={filter}
                      placeholder="Filter the list"
                      aria-label="Filter the listing"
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
                <PlanAction
                  key={planKey(plan)}
                  kind="snap_restore"
                  body={plan.body}
                  words={words}
                  label="Restore"
                  setup={setup}
                />
              ) : (
                <p className="small muted" data-testid="restore-pick">
                  Pick at least one path from the listing.
                </p>
              )}
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
