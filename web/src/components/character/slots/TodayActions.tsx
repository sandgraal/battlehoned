"use client";

import { useState } from "react";

import { PlanAction } from "@/components/ui/PlanAction";
import type { PlanSetup } from "@/lib/plans";
import {
  ADDRESS_MAX,
  linkSetBody,
  linkSetWords,
  NOTE_MAX,
  notePlanBody,
  noteSetWords,
  type Target,
} from "@/lib/today";

const FIELD = { display: "block", width: "100%", maxWidth: "44rem", margin: "4px 0 8px", font: "inherit" } as const;

/** Write the note: the command (and, later, Apply on my PC) follows what is typed. */
export function SaveNote({ target, draft, setup }: { target: Target; draft: string; setup: PlanSetup }) {
  const [text, setText] = useState(draft);
  return (
    <div data-testid="save-note">
      <label className="small">
        Your note for this character
        <textarea
          rows={3}
          maxLength={NOTE_MAX}
          value={text}
          style={FIELD}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
      </label>
      {text.trim() ? (
        // Keyed by the text: a changed note is a new plan, not the one already queued.
        <PlanAction
          key={text}
          kind="note"
          body={notePlanBody(target, text)}
          words={noteSetWords(target, text)}
          label="Save the note"
          setup={setup}
        />
      ) : (
        <p className="muted small">Type a note to get the command that saves it.</p>
      )}
    </div>
  );
}

/** Paste an address to keep for this character. */
export function SaveLink({ target, setup }: { target: Target; setup: PlanSetup }) {
  const [address, setAddress] = useState("");
  const given = address.trim();
  return (
    <div data-testid="save-link">
      <label className="small">
        An address to keep (a ForeverTwinking page or build, or a Warcraft Logs report)
        <input
          type="text"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          maxLength={ADDRESS_MAX}
          value={address}
          style={FIELD}
          onChange={(e) => {
            setAddress(e.target.value);
          }}
        />
      </label>
      {given ? (
        <PlanAction
          key={given}
          kind="link"
          body={linkSetBody(target, given)}
          words={linkSetWords(target, given)}
          label="Save the address"
          setup={setup}
        />
      ) : (
        <p className="muted small">Paste an address to get the command that keeps it.</p>
      )}
    </div>
  );
}
