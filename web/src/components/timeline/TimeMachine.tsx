"use client";

import Link from "next/link";
import { useState } from "react";

import type { Then } from "@/lib/chronicle";
import { formatDate } from "@/lib/format";

/** The codex, turned back: the character's page as it read at any save. */
export function TimeMachine({ saves, codexHref }: { saves: Then[]; codexHref: string }) {
  // `saves` is newest first; the slider runs oldest (left) to newest (right).
  const last = saves.length - 1;
  const [at, setAt] = useState(last);
  const page = saves[last - at];
  if (!page) return null;
  const known = page.slots.filter((s) => s.known && s.name);
  return (
    <section className="panel time-machine" aria-labelledby="tm-title" data-testid="time-machine">
      <h2 id="tm-title">Time machine</h2>
      <p className="small muted">Turn back to any save and read the codex as it was that day.</p>
      {last > 0 ? (
        <div className="tm-controls">
          <button type="button" className="button button-ghost" disabled={at === 0} onClick={() => { setAt(at - 1); }}>
            ‹ Earlier
          </button>
          <input
            type="range"
            min={0}
            max={last}
            value={at}
            aria-label="Save to show"
            aria-valuetext={formatDate(page.savedAt)}
            data-testid="tm-slider"
            onChange={(e) => { setAt(Number(e.target.value)); }}
          />
          <button type="button" className="button button-ghost" disabled={at === last} onClick={() => { setAt(at + 1); }}>
            Later ›
          </button>
        </div>
      ) : (
        <p className="small muted">There is one save so far. The next one you sync adds a page to turn to.</p>
      )}
      <article className="tm-page" data-testid="tm-page" aria-live="polite">
        <p className="tm-date">{formatDate(page.savedAt)}</p>
        <p className="tm-title">
          Level {page.level ?? "?"}
          {page.spec ? ` ${page.spec}` : ""} · item level {page.itemLevel}
        </p>
        {page.professions.length ? (
          <p className="tm-profs">{page.professions.map((p) => `${p.name} ${p.rank}`).join(" · ")}</p>
        ) : null}
        {known.length ? (
          <ul className="tm-gear">
            {known.map((s) => (
              <li key={s.slot}>
                <span className="tm-slot">{s.slotName}</span>
                <span>
                  {s.name}
                  {s.itemLevel !== null ? <span className="tm-ilvl"> {s.itemLevel}</span> : null}
                  {s.changedSince ? <span className="tm-since">now: {s.now ?? "empty"}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p>No gear is on record for this save.</p>
        )}
        {page.caveat ? <p className="tm-caveat">{page.caveat}</p> : null}
      </article>
      <p className="small">
        <Link href={codexHref}>Open the printable codex</Link>
      </p>
    </section>
  );
}
