"use client";

import { useState } from "react";

import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import { InTerminal } from "@/components/character/InTerminal";
import { LocalCommand } from "@/components/ui/LocalCommand";
import { livePlan } from "@/components/ui/PlanAction";
import { formatDate } from "@/lib/format";
import type { PlanSetup } from "@/lib/plans";
import {
  ADDRESS_MAX,
  linkForgetBody,
  linkForgetWords,
  linkSetBody,
  linkSetWords,
  NOTE_MAX,
  noteClearWords,
  notePlanBody,
  noteSetWords,
  type NoteView,
} from "@/lib/today";

const FIELD = { display: "block", width: "100%", maxWidth: "44rem", margin: "4px 0 8px", font: "inherit" } as const;

/** A note's lines as one, blank lines dropped. */
export function oneLine(text: string): string {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ");
}

function When({ at }: { at: string }) {
  return <time dateTime={at}>{formatDate(at)}</time>;
}

/**
 * The note and the saved links: their fields and Apply buttons, and the
 * commands that do the same in one closed block at the end.
 */
export function NoteAndLinks({ view, setup }: { view: NoteView; setup: PlanSetup }) {
  const t = view.target;
  const [text, setText] = useState(view.draft);
  const [address, setAddress] = useState("");
  const given = address.trim();
  const commands: { label: string; words: readonly string[] }[] = [];
  if (t) {
    if (view.text) commands.push({ label: "Forget the note", words: noteClearWords(t) });
    if (text.trim()) commands.push({ label: "Save the note", words: noteSetWords(t, text) });
    for (const l of view.links) {
      if (linkForgetBody(t, l.site, l.kind)) {
        commands.push({ label: `Forget the ${l.siteName} ${l.kind}`, words: linkForgetWords(t, l.site, l.kind) });
      }
    }
    if (given) commands.push({ label: "Save the address", words: linkSetWords(t, given) });
  }
  return (
    <div data-testid="note-and-links">
      <h3 className="sub-title">Note</h3>
      {view.text ? (
        <div className="note-card" data-testid="slot-note">
          <blockquote style={{ whiteSpace: "pre-wrap" }}>{view.text}</blockquote>
          {view.savedAt ? (
            <p className="small muted">
              Saved <When at={view.savedAt} />
            </p>
          ) : null}
        </div>
      ) : (
        <p className="muted small" data-testid="slot-note">
          {view.absent ?? "No note yet."}
        </p>
      )}
      {t ? (
        <>
          {view.text ? (
            <ApplyOnMyPc setup={setup} plan={livePlan("note", notePlanBody(t, null))} label="Forget the note" />
          ) : null}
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
            {text.includes("\n") ? (
              <div data-testid="note-lines">
                <p className="small">
                  This note has line breaks. battlehoned keeps them, but a command with line breaks is not offered to
                  copy. Join the lines here, or type the command in your terminal yourself, with the note in quotes.
                </p>
                <button
                  type="button"
                  className="button button-ghost"
                  onClick={() => {
                    setText(oneLine(text));
                  }}
                >
                  Join into one line
                </button>
              </div>
            ) : null}
            {text.trim() ? (
              // Keyed by the text: a changed note is a new plan, not the one already queued.
              <ApplyOnMyPc key={text} setup={setup} plan={livePlan("note", notePlanBody(t, text))} label="Save the note" />
            ) : null}
          </div>
        </>
      ) : null}

      <h3 className="sub-title">Saved links</h3>
      {view.links.length === 0 ? (
        <p className="muted small" data-testid="no-saved-links">
          No address saved for this character.
        </p>
      ) : (
        <ul data-testid="saved-links">
          {view.links.map((l) => (
            <li key={`${l.site} ${l.kind}`}>
              {l.url ? (
                <a href={l.url} target="_blank" rel="noopener noreferrer">
                  {l.label || l.siteName}
                </a>
              ) : (
                <span>{l.label || l.siteName}</span>
              )}{" "}
              <span className="small muted">
                {l.siteName}
                {l.savedAt ? (
                  <>
                    , saved <When at={l.savedAt} />
                  </>
                ) : null}
              </span>
              {t ? (
                <ApplyOnMyPc
                  setup={setup}
                  plan={livePlan("link", linkForgetBody(t, l.site, l.kind))}
                  label={`Forget the ${l.siteName} ${l.kind}`}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {t ? (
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
            <ApplyOnMyPc key={given} setup={setup} plan={livePlan("link", linkSetBody(t, given))} label="Save the address" />
          ) : null}
        </div>
      ) : null}
      {commands.length ? (
        <InTerminal>
          {commands.map((c, i) => (
            <LocalCommand key={c.label} words={c.words} label={c.label} switcher={i === 0} />
          ))}
        </InTerminal>
      ) : null}
    </div>
  );
}
