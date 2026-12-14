"use client";

import { useState } from "react";

import { spellsView, type SpellFilter } from "@/lib/character";
import type { CharSpellsReport } from "@/lib/reports";

import { ItemIcon } from "./ItemIcon";

const FILTERS: [SpellFilter, string][] = [
  ["all", "All"],
  ["key", "With a key"],
  ["no-key", "No key"],
];

/** The spellbook, with the key / no-key filter the local tab has. */
export function Spells({ report }: { report: CharSpellsReport }) {
  const [filter, setFilter] = useState<SpellFilter>("all");
  const view = spellsView(report, filter);
  const counts: Record<SpellFilter, number> = { all: view.total, key: view.withKey, "no-key": view.noKey };
  return (
    <div className="spells" data-testid="spells">
      <p className="spells-summary">
        <strong>{view.total}</strong> in the spellbook · <strong>{view.noKey}</strong> active spells have no key
        {view.viaMacro ? (
          <>
            {" "}
            · <strong>{view.viaMacro}</strong> more may be cast only by a macro
          </>
        ) : null}
      </p>
      <div className="seg" role="group" aria-label="Show">
        {FILTERS.map(([key, word]) => (
          <button
            key={key}
            type="button"
            className="seg-btn"
            aria-pressed={filter === key}
            data-testid={`spells-filter-${key}`}
            onClick={() => {
              setFilter(key);
            }}
          >
            {word} <span className="seg-n">{counts[key]}</span>
          </button>
        ))}
      </div>
      {view.tabs.length === 0 ? (
        <p className="muted">No spell matches this filter.</p>
      ) : (
        view.tabs.map((tab) => (
          <section key={tab.index} className="spell-tab" aria-label={tab.label}>
            <h3>{tab.label}</h3>
            <ul className="spell-grid">
              {tab.spells.map((s) => (
                <li key={s.slot} className={`spell${s.noKey ? " spell-nokey" : ""}${s.passive ? " spell-passive" : ""}`} data-testid="spell">
                  <ItemIcon icon={s.icon} size={34} />
                  <div className="spell-text">
                    <p className="spell-name">
                      {s.wowhead ? (
                        <a href={s.wowhead} target="_blank" rel="noopener noreferrer">
                          {s.name}
                        </a>
                      ) : (
                        s.name
                      )}
                      {s.subtext ? <span className="spell-sub"> {s.subtext}</span> : null}
                    </p>
                    <p className="spell-how small">
                      {s.keys.length ? (
                        s.keys.map((k, i) => (
                          <kbd key={`${k}-${i}`} className="kbd">
                            {k}
                          </kbd>
                        ))
                      ) : (
                        <span className={s.noKey ? "warn" : "muted"}>{s.how}</span>
                      )}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      {view.absent ? <p className="muted small">{view.absent}</p> : null}
    </div>
  );
}
