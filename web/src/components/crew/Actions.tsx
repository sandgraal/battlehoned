"use client";

import { useState } from "react";

import { planKey } from "@/components/addons/actionPlans";
import { PlanAction } from "@/components/ui/PlanAction";
import { visible } from "@/lib/safetext";
import type { Plan } from "@/lib/plans";

import {
  FORGET_ALL,
  forgetPlan,
  HELPFUL_TAG,
  noteProblem,
  notePlan,
  ratePlan,
  SEND,
  SYNC,
  taggedNote,
  type Asked,
} from "./crew";
import styles from "./crew.module.css";

// What each plan changes, as `wowlab crew <command> --help` says it. No words
// about a confirmation: how a plan is approved is the sync's to say (ADR-0054).

/** Rate, note and forget one player. */
export const EDIT_WORDS =
  "Applied on your PC with the game closed. It changes the lab-addon's saved data in your game folder and wowlab's crew database (in wowlab's own data folder); a snapshot is taken first and `wowlab undo` puts the game file back. For a player the game's list no longer holds, only the crew database is changed, and that cannot be undone.";
export const SEND_WORDS =
  "Applied on your PC with the game closed. It writes the records into the lab-addon's saved data in your game folder; a snapshot is taken first and `wowlab undo` takes them out again.";
export const FORGET_ALL_WORDS =
  "Removes every player, ratings and notes included. Players the game's list holds are removed from your game folder after a snapshot, which `wowlab undo` restores. Players that only wowlab's crew database still holds are gone for good: that cannot be undone.";
export const DATA_FOLDER_WORDS =
  "Changes only wowlab's own data folder (its crew database), not the game folder.";

function One<B extends object>({ kind, asked, label }: { kind: string; asked: Asked<B> | null; label: string }) {
  if (asked === null) return null;
  const plan = { kind, body: asked.body } as Plan;
  // A new plan is a new button: a "Queued" shown for the last one is never shown for this.
  return <PlanAction key={planKey(plan)} kind={kind} body={asked.body} words={asked.words} label={label} />;
}

/** Sync the crew database, and send the records into the game: on the crew book's page. */
export function BookActions() {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className={styles.actions} data-testid="crew-book-actions">
      <div>
        <h3>Bring the crew database up to date</h3>
        <p className="small muted" data-testid="crew-words-data">
          {DATA_FOLDER_WORDS}
        </p>
        <One kind="crew_sync" asked={SYNC} label="Sync the crew database" />
      </div>
      <div>
        <h3>Send each player&apos;s record to the game</h3>
        <p className="small muted" data-testid="crew-words-game">
          {SEND_WORDS}
        </p>
        <One kind="crew_send" asked={SEND} label="Send the records to the game" />
      </div>
      <details>
        <summary>Forget every player</summary>
        <p className={`small ${styles.warn}`}>
          {FORGET_ALL_WORDS}
        </p>
        <label className="small">
          <input type="checkbox" checked={confirm} onChange={(e) => { setConfirm(e.target.checked); }} data-testid="crew-forget-all-sure" /> I
          want every player forgotten
        </label>
        {confirm ? <One kind="crew_forget" asked={FORGET_ALL} label="Forget every player" /> : null}
      </details>
    </div>
  );
}

/** Rate, note and forget one player. */
export function PlayerActions({
  keyName,
  rating,
  note,
  helpful = false,
}: {
  keyName: string;
  rating: "good" | "bad" | null;
  note: string | null;
  helpful?: boolean;
}) {
  const [text, setText] = useState(note ?? "");
  const kept = taggedNote(helpful, text);
  const problem = text === "" ? null : noteProblem(kept ?? "");
  const tag = taggedNote(!helpful, note);
  return (
    <div className={styles.actions} data-testid="crew-player-actions">
      <p className="small muted" data-testid="crew-words-game">
        {EDIT_WORDS}
      </p>
      <div className={styles.row}>
        <strong>Rating{rating ? `: ${rating}` : ""}</strong>
        <One kind="crew_rate" asked={ratePlan(keyName, "good")} label="Rate good" />
        <One kind="crew_rate" asked={ratePlan(keyName, "bad")} label="Rate bad" />
        {rating ? <One kind="crew_rate" asked={ratePlan(keyName, null)} label="Take the rating away" /> : null}
      </div>
      <div className={styles.row}>
        <strong>Tag{helpful ? ": helpful" : ""}</strong>
        <One kind="crew_note" asked={notePlan(keyName, tag)} label={helpful ? "Take the helpful tag away" : "Tag helpful"} />
        <span className="small muted">
          Kept as {HELPFUL_TAG} at the start of your note, so the game&apos;s tooltip shows it too.
        </span>
      </div>
      <div>
        <label className={styles.field}>
          Note (one line, at most 2,000 bytes: an accented letter counts as two or more; no | character)
          <textarea
            rows={2}
            maxLength={2000}
            value={text}
            onChange={(e) => { setText(e.target.value.replace(/[\r\n]+/g, " ")); }}
            data-testid="crew-note-text"
          />
        </label>
        {problem ? (
          <p role="alert" className="small" data-testid="crew-note-problem">
            {visible(problem)}
          </p>
        ) : null}
        <div className={styles.row}>
          {text !== "" && problem === null ? <One kind="crew_note" asked={notePlan(keyName, kept)} label="Save the note" /> : null}
          {note ? <One kind="crew_note" asked={notePlan(keyName, taggedNote(helpful, null))} label="Take the note away" /> : null}
        </div>
      </div>
      <div className={styles.row}>
        <One kind="crew_forget" asked={forgetPlan(keyName)} label="Forget this player" />
      </div>
    </div>
  );
}
