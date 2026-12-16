"use client";

import Link from "next/link";
import { useState } from "react";

import { noteProblem, notePlan } from "@/components/crew/crew";
import { PlanAction } from "@/components/ui/PlanAction";
import { visible } from "@/lib/safetext";

import styles from "./matches.module.css";

/**
 * A note on a rival who keeps killing you, kept in the crew book through the
 * existing `crew_note` plan. The draft holds only what was counted; the
 * player edits it.
 */
export function RivalNote({ player, draft }: { player: string; draft: string }) {
  const [text, setText] = useState(draft);
  const problem = noteProblem(text);
  const asked = notePlan(player, text);
  return (
    <details className={styles.action} data-testid="rival-note">
      <summary>Write a note on {visible(player)}</summary>
      <label className="small">
        Your note
        <textarea rows={2} value={text} onChange={(e) => { setText(e.target.value.replace(/[\r\n]+/g, " ")); }} />
      </label>
      <p className="small muted">
        It replaces any note you already have on this player (
        <Link href={`/crew/player/${encodeURIComponent(player)}`}>see the crew book</Link>), and reaches your game
        folder once the companion is running and the game is closed, with a snapshot first.
      </p>
      {asked ? (
        <PlanAction key={text} kind="crew_note" body={asked.body} words={asked.words} label="Save the note" />
      ) : (
        <p className="warn small" role="status">
          {problem ?? "This player cannot be named in a command here."}
        </p>
      )}
    </details>
  );
}
