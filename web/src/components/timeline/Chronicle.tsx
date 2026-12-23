"use client";

import { useEffect, useMemo, useState } from "react";

import { ItemIcon } from "@/components/character/ItemIcon";
import type { TimelineChange, TimelineView } from "@/lib/character";
import { FILTERS, highlights, moments, monthLabel, type BattleDay, type EventFilter } from "@/lib/chronicle";
import { formatDate } from "@/lib/format";

/** The newest moment this browser had seen on this character's timeline. */
function useSeen(key: string | null, newest: string): string | null {
  const [seen, setSeen] = useState<string | null>(null);
  useEffect(() => {
    if (!key || !newest) return;
    try {
      const before = window.localStorage.getItem(key);
      // The stored mark is only readable once the page is in the browser.
      setSeen(before);
      if (!before || newest > before) window.localStorage.setItem(key, newest);
    } catch {
      // Storage is off: nothing is marked new.
    }
  }, [key, newest]);
  return seen;
}

function shownUnder(filter: EventFilter, c: TimelineChange): boolean {
  if (filter === "gear") return c.kind === "gear";
  if (filter === "professions") return c.kind === "profession";
  if (filter === "talents") return c.kind === "talents" || c.kind === "spec";
  return true;
}

/** Every save and battle day, newest first, by month, filtered and marked new. */
export function Chronicle({
  view,
  days = [],
  seenKey = null,
}: {
  view: TimelineView;
  days?: BattleDay[];
  seenKey?: string | null;
}) {
  const [filter, setFilter] = useState<EventFilter>("all");
  const all = useMemo(() => moments(view, days, "all"), [view, days]);
  const list = moments(view, days, filter);
  const seen = useSeen(seenKey, all[0]?.at ?? "");
  const fresh = seen ? all.filter((m) => m.at > seen).length : 0;
  return (
    <>
      {fresh ? (
        <p className="chron-new" role="status" data-testid="timeline-new">
          {fresh} new since your last visit.
        </p>
      ) : null}
      <div className="chron-filters" role="group" aria-label="Show">
        {FILTERS.filter((f) => f.id !== "battles" || days.length).map((f) => (
          <button
            key={f.id}
            type="button"
            className="chron-filter"
            aria-pressed={filter === f.id}
            onClick={() => {
              setFilter(f.id);
            }}
          >
            {f.label}
          </button>
        ))}
      </div>
      {list.length === 0 ? <p className="muted">Nothing of this kind on record yet.</p> : null}
      <ol className="tl-list">
        {list.map((m, i) => {
          const month = monthLabel(m.at);
          const head =
            i === 0 || month !== monthLabel(list[i - 1]?.at ?? "") ? <h3 className="chron-month">{month}</h3> : null;
          const fresher = seen !== null && m.at > seen ? <span className="badge badge-new">New</span> : null;
          if (m.kind === "battle") {
            const d = m.day;
            return (
              <li key={`b${d.day}`} className="tl-entry tl-battle" data-testid="timeline-battle">
                {head}
                <div className="tl-when">
                  <time dateTime={d.at}>{formatDate(d.at)}</time>
                  {fresher}
                </div>
                <p className="tl-head">
                  {d.matches} battleground{d.matches === 1 ? "" : "s"}: {d.wins} won, {d.losses} lost
                </p>
                <p className="small muted">
                  {d.maps.join(", ")} · {d.killingBlows} killing blows
                </p>
                {d.bests.length ? (
                  <ul className="chron-tags">
                    {d.bests.map((b) => (
                      <li key={b} className="chron-tag chron-tag-best">
                        {b}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          }
          const e = m.entry;
          const tags = highlights(e);
          const changes = e.changes.filter((c) => shownUnder(filter, c));
          return (
            <li key={`s${e.savedAt}-${i}`} className="tl-entry" data-testid="timeline-entry">
              {head}
              <div className="tl-when">
                <time dateTime={e.savedAt}>{formatDate(e.savedAt)}</time>
                {e.live ? <span className="badge badge-final">Latest</span> : null}
                {fresher}
              </div>
              <p className="tl-head">
                Level {e.level ?? "?"}
                {e.levelGain ? <span className="gain"> +{e.levelGain}</span> : null} · item level {e.itemLevel}
              </p>
              {tags.length ? (
                <ul className="chron-tags">
                  {tags.map((t) => (
                    <li key={t} className="chron-tag">
                      {t}
                    </li>
                  ))}
                </ul>
              ) : null}
              {e.first ? (
                <p className="small muted">The oldest save battlehoned has.</p>
              ) : e.changes.length === 0 ? (
                <p className="small muted">Nothing changed in level, gear, professions or talents.</p>
              ) : changes.length ? (
                <ul className="tl-changes">
                  {changes.map((c, n) => (
                    <li key={`${c.kind}-${n}`} className={`tl-change tl-${c.kind}`}>
                      {c.kind === "gear" ? <ItemIcon icon={c.icon} size={28} /> : <span className="tl-glyph" aria-hidden="true" />}
                      <span>{c.text}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ol>
    </>
  );
}
