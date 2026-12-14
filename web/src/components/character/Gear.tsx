import type { Banner, DollSlot, Paperdoll as PaperdollData, TwinkCandidate, TwinkView } from "@/lib/character";
import { dash, oneDecimal, sentence } from "@/lib/character";

import { ItemIcon } from "./ItemIcon";

function gapLabel(gap: number): string {
  return `+${oneDecimal(gap).replace(/\.0$/, "")}`;
}

function Slot({ s, side }: { s: DollSlot; side: "left" | "right" | "bottom" }) {
  const icon = (
    <ItemIcon icon={s.icon} quality={s.quality} label={s.name ?? s.slotName} empty={s.empty} size={46}>
      {s.itemLevel !== null ? <span className="ilvl">{s.itemLevel}</span> : null}
    </ItemIcon>
  );
  return (
    <li className={`doll-slot doll-${side}${s.empty ? " is-empty" : ""}`} data-testid={`slot-${s.slot}`}>
      <span className="doll-icon-wrap">
        {s.wowhead && !s.empty ? (
          <a className="doll-icon" href={s.wowhead} target="_blank" rel="noopener noreferrer" aria-label={`${s.slotName}: ${s.name ?? ""} on Wowhead`}>
            {icon}
          </a>
        ) : (
          <span className="doll-icon">{icon}</span>
        )}
        {s.gap !== null ? (
          <a className="gap-chip" href={`#twink-slot-${s.slot}`} title={`An item scores ${gapLabel(s.gap)} more for the bracket`} data-testid={`gap-${s.slot}`}>
            {gapLabel(s.gap)}
          </a>
        ) : null}
      </span>
      <span className="doll-text">
        <span className="doll-slot-name">{s.slotName}</span>
        {s.empty ? (
          <span className="doll-item muted">Empty</span>
        ) : s.wowhead ? (
          <a className={`doll-item q-${s.quality}`} href={s.wowhead} target="_blank" rel="noopener noreferrer">
            {s.name}
          </a>
        ) : (
          <span className={`doll-item q-${s.quality}`}>{s.name}</span>
        )}
      </span>
    </li>
  );
}

export function Paperdoll({ doll, banner }: { doll: PaperdollData; banner: Banner }) {
  return (
    <div className="doll" data-testid="paperdoll">
      <ol className="doll-col doll-col-left" aria-label="Left side">
        {doll.left.map((s) => (
          <Slot key={s.slot} s={s} side="left" />
        ))}
      </ol>
      <div className="doll-centre" aria-hidden="true">
        <div className="doll-figure">
          <span className="doll-sigil">{banner.className?.[0] ?? "?"}</span>
        </div>
        <p className="doll-ilvl">
          <span>{doll.itemLevel}</span>
          <small>equipped item level</small>
        </p>
        <p className="doll-count">{doll.worn} items worn</p>
      </div>
      <ol className="doll-col doll-col-right" aria-label="Right side">
        {doll.right.map((s) => (
          <Slot key={s.slot} s={s} side="right" />
        ))}
      </ol>
      <ol className="doll-bottom" aria-label="Weapons">
        {doll.bottom.map((s) => (
          <Slot key={s.slot} s={s} side="bottom" />
        ))}
      </ol>
      {doll.iconsAbsent ? <p className="muted small doll-note">{doll.iconsAbsent}</p> : null}
    </div>
  );
}

function ItemName({ c }: { c: TwinkCandidate }) {
  return c.wowhead ? (
    <a className={`q-${c.quality}`} href={c.wowhead} target="_blank" rel="noopener noreferrer">
      {c.name}
    </a>
  ) : (
    <span className={`q-${c.quality}`}>{c.name}</span>
  );
}

export function TwinkGaps({ view }: { view: TwinkView }) {
  return (
    <div className="twink" data-testid="twink">
      <div className="twink-summary">
        <div className="twink-bracket">
          <span className="twink-bracket-n">{dash(view.bracket)}</span>
          <span className="small muted">bracket</span>
        </div>
        <p>
          {view.upgrades > 0 ? (
            <>
              <strong>{view.upgrades} slots</strong> can do better for the level {dash(view.bracket)}{" "}
              bracket, worth <strong className="gap-total">{gapLabel(view.totalGap)}</strong> score in all.
            </>
          ) : (
            <>Every slot holds the best item listed for the level {dash(view.bracket)} bracket, or cannot be scored.</>
          )}
          {view.weights ? <span className="muted"> Weights: {view.weights}.</span> : null}
          {view.planner ? (
            <>
              {" "}
              <a href={view.planner} target="_blank" rel="noopener noreferrer">
                Plan it on ForeverTwinking
              </a>
            </>
          ) : null}
        </p>
      </div>
      <ul className="twink-rows">
        {view.rows.map((r) => (
          <li key={r.slot} id={`twink-slot-${r.slot}`} className={`twink-row v-${r.verdict}`} data-testid={`twink-${r.slot}`}>
            <details open={r.verdict === "upgrade" && (r.gap ?? 0) >= 3}>
              <summary>
                <span className="twink-slot">{r.slotName}</span>
                <span className="twink-pair">
                  <span className="twink-item">
                    <ItemIcon icon={r.worn?.icon ?? null} quality={r.worn?.quality} size={30} empty={!r.worn} />
                    <span className="twink-item-name">{r.worn ? <ItemName c={r.worn} /> : <span className="muted">Empty</span>}</span>
                  </span>
                  {r.best && !r.best.worn ? (
                    <>
                      {r.verdict === "upgrade" ? (
                        <span className="twink-arrow" aria-label="could be">
                          →
                        </span>
                      ) : (
                        <span className="twink-alt small muted">best listed</span>
                      )}
                      <span className="twink-item">
                        <ItemIcon icon={r.best.icon} quality={r.best.quality} size={30} />
                        <span className="twink-item-name">
                          <ItemName c={r.best} />
                        </span>
                      </span>
                    </>
                  ) : null}
                </span>
                <span className="twink-verdict">
                  {r.verdict === "upgrade" && r.gap !== null ? (
                    <span className="gap-chip">{gapLabel(r.gap)}</span>
                  ) : r.verdict === "best" ? (
                    <span className="best-chip">Best listed</span>
                  ) : (
                    <span className="muted small">Not scored</span>
                  )}
                </span>
              </summary>
              <div className="twink-detail">
                {r.words ? <p className="muted small">{sentence(r.words)}</p> : null}
                {r.candidates.length === 0 ? (
                  <p className="muted small">No candidate in the game tables for this slot.</p>
                ) : (
                  <ol className="candidates">
                    {r.candidates.map((c, i) => (
                      <li key={`${c.itemId}-${i}`} className={c.worn ? "is-worn" : undefined}>
                        <ItemIcon icon={c.icon} quality={c.quality} size={34} />
                        <div>
                          <p className="cand-name">
                            <ItemName c={c} /> {c.worn ? <span className="best-chip">Worn</span> : null}
                          </p>
                          <p className="cand-stats small">{c.stats || "No scored stats"}</p>
                          <p className="cand-meta small muted">
                            Item level {dash(c.itemLevel)}
                            {c.requiredLevel ? ` · requires level ${c.requiredLevel}` : ""}
                            {c.source ? ` · ${c.source}` : ""}
                          </p>
                        </div>
                        <span className="cand-score mono">{c.score !== null ? oneDecimal(c.score) : "—"}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </details>
          </li>
        ))}
      </ul>
      <details className="notes">
        <summary>How the scores are worked out</summary>
        <ul>
          {view.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
