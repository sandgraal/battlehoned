"use client";

import { WOWLAB } from "@/lib/command";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { LocalCommand } from "@/components/ui/LocalCommand";
import type { Banner, DollSlot, Paperdoll as PaperdollData, TwinkCandidate, TwinkRow, TwinkView } from "@/lib/character";
import { dash, oneDecimal, sentence } from "@/lib/character";

import { ItemIcon } from "./ItemIcon";

function gapLabel(gap: number): string {
  return `+${oneDecimal(gap).replace(/\.0$/, "")}`;
}

/** What planning adds to the gear: each slot's twink row, the chosen one, and how to choose. */
export interface Planning {
  rows: ReadonlyMap<number, TwinkRow>;
  selected: number | null;
  select: (slot: number) => void;
}

function mark(row: TwinkRow): ReactNode {
  if (row.verdict === "upgrade" && row.gap !== null) return <span className="gap-chip">{gapLabel(row.gap)}</span>;
  if (row.verdict === "best") return <span className="best-chip" aria-hidden="true">✓</span>;
  return null;
}

function said(row: TwinkRow): string {
  if (row.verdict === "upgrade" && row.gap !== null) return `an item scores ${gapLabel(row.gap)} more`;
  return row.verdict === "best" ? "best listed item worn" : "not scored";
}

function Slot({ s, side, planning }: { s: DollSlot; side: "left" | "right" | "bottom"; planning: Planning | null }) {
  const icon = (
    <ItemIcon icon={s.icon} quality={s.quality} label={s.name ?? s.slotName} empty={s.empty} size={46}>
      {s.itemLevel !== null ? <span className="ilvl">{s.itemLevel}</span> : null}
    </ItemIcon>
  );
  const row = planning?.rows.get(s.slot) ?? null;
  const chosen = row !== null && planning?.selected === s.slot;
  const upgrade = row?.verdict === "upgrade";
  return (
    <li
      className={`doll-slot doll-${side}${s.empty ? " is-empty" : ""}${upgrade ? " has-gap" : ""}${chosen ? " is-chosen" : ""}`}
      data-testid={`slot-${s.slot}`}
    >
      <span className="doll-icon-wrap">
        {row && planning ? (
          <button
            type="button"
            id={`gear-slot-${s.slot}`}
            className="doll-icon doll-pick"
            aria-pressed={chosen}
            aria-label={`Suggestions for ${s.slotName}: ${said(row)}`}
            data-testid={`pick-${s.slot}`}
            onClick={() => {
              planning.select(s.slot);
            }}
          >
            {icon}
            <span className="doll-mark" data-testid={upgrade ? `gap-${s.slot}` : undefined}>
              {mark(row)}
            </span>
          </button>
        ) : s.wowhead && !s.empty ? (
          <a className="doll-icon" href={s.wowhead} target="_blank" rel="noopener noreferrer" aria-label={`${s.slotName}: ${s.name ?? ""} on Wowhead`}>
            {icon}
          </a>
        ) : (
          <span className="doll-icon">{icon}</span>
        )}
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

/** The gear slots around the centre panel, where the character's model is. */
export function Paperdoll({
  doll,
  banner,
  model = null,
  planning = null,
}: {
  doll: PaperdollData;
  banner: Banner;
  model?: ReactNode;
  planning?: Planning | null;
}) {
  const column = (list: DollSlot[], side: "left" | "right" | "bottom") =>
    list.map((s) => <Slot key={s.slot} s={s} side={side} planning={planning} />);
  return (
    <div className="doll" data-testid="paperdoll">
      <ol className="doll-col doll-col-left" aria-label="Left side">
        {column(doll.left, "left")}
      </ol>
      <div className="doll-centre">
        {model}
        <p className="doll-ilvl">
          <span>{doll.itemLevel}</span>
          <small>equipped item level</small>
        </p>
        <p className="doll-count">
          {banner.className ? `${banner.className} · ` : ""}
          {doll.worn} items worn
        </p>
      </div>
      <ol className="doll-col doll-col-right" aria-label="Right side">
        {column(doll.right, "right")}
      </ol>
      <ol className="doll-bottom" aria-label="Weapons">
        {column(doll.bottom, "bottom")}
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

function TwinkDetail({ r }: { r: TwinkRow }) {
  return (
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
  );
}

export function TwinkSummary({ view }: { view: TwinkView }) {
  return (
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
  );
}

/** Every slot as a list, for reading them all at once. */
export function TwinkList({ view }: { view: TwinkView }) {
  return (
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
            <TwinkDetail r={r} />
          </details>
        </li>
      ))}
    </ul>
  );
}

export function TwinkNotes({ view }: { view: TwinkView }) {
  return (
    <details className="notes">
      <summary>How the scores are worked out</summary>
      <ul>
        {view.notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </details>
  );
}

/** The brackets the report knows: the synced one is on the gear, another is a command to run. */
function BracketChoice({ view, character }: { view: TwinkView; character: string | null }) {
  const [picked, setPicked] = useState(view.bracket);
  if (view.brackets.length === 0) return null;
  const words = [...WOWLAB, "char", "twink", "--bracket", String(picked)];
  return (
    <fieldset className="twink-choices" data-testid="bracket-choice">
      <legend>Bracket</legend>
      <div className="twink-choice-row">
        {view.brackets.map((b) => (
          <label key={b} className="twink-choice">
            <input type="radio" name="bracket" checked={picked === b} onChange={() => { setPicked(b); }} />
            <span>{b}</span>
          </label>
        ))}
      </div>
      {picked !== null && picked !== view.bracket ? (
        <div data-testid="bracket-command">
          <p className="small muted">
            The gear shows the {dash(view.bracket)} bracket, the one your computer synced. To plan the {picked} bracket,
            run this on your computer; its answer prints there. Add <code>--weights</code> to score with another set of
            weights.
          </p>
          <LocalCommand words={character ? [...words, "--character", character] : words} label={`Plan the ${picked} bracket`} />
        </div>
      ) : null}
    </fieldset>
  );
}

/** The chosen slot's suggestions, under the gear. */
function Suggestions({ row, close }: { row: TwinkRow; close: () => void }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: "nearest" });
  }, [row.slot]);
  return (
    <section
      ref={box}
      tabIndex={-1}
      className="twink-picked"
      aria-labelledby="twink-picked-title"
      data-testid="slot-suggestions"
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
    >
      <header className="twink-picked-head">
        <h3 id="twink-picked-title">{row.slotName}: suggestions</h3>
        <button type="button" className="button button-ghost" onClick={close}>
          Close
        </button>
      </header>
      <p className="small">
        Worn: {row.worn ? <ItemName c={row.worn} /> : <span className="muted">nothing</span>}
        {row.verdict === "upgrade" && row.gap !== null ? <> · <span className="gap-chip">{gapLabel(row.gap)}</span></> : null}
      </p>
      <TwinkDetail r={row} />
    </section>
  );
}

/**
 * The gear around the model, with twink gaps planned in place: one link marks
 * the gaps on the slots, and a slot shows its suggestions.
 */
export function GearBoard({
  doll,
  banner,
  model,
  view,
  twinkStatus,
  character,
}: {
  doll: PaperdollData | null;
  banner: Banner | null;
  model: ReactNode;
  view: TwinkView | null;
  /** When the twink report was synced, or that it was not. */
  twinkStatus: ReactNode;
  character: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);

  useEffect(() => {
    const fromAddress = () => {
      if (window.location.hash.startsWith("#twink")) setOpen(true);
    };
    fromAddress();
    window.addEventListener("hashchange", fromAddress);
    return () => {
      window.removeEventListener("hashchange", fromAddress);
    };
  }, []);

  const rows = new Map((view?.rows ?? []).map((r) => [r.slot, r]));
  const row = open && selected !== null ? (rows.get(selected) ?? null) : null;

  return (
    <div className="gear-board">
      <p className="gear-plan">
        <a
          href="#twink"
          data-testid="plan-twink"
          aria-expanded={open}
          aria-controls="twink"
          onClick={(e) => {
            e.preventDefault();
            setOpen(!open);
          }}
        >
          {open ? "Close twink gap planning" : "Plan twink gaps"}
        </a>
      </p>
      <div id="twink" className="twink-plan" data-testid="panel-char-twink" hidden={!open}>
        {twinkStatus}
        {view ? (
          <div data-testid="twink">
            <TwinkSummary view={view} />
            <BracketChoice view={view} character={character} />
            <p className="small muted">Press a slot&apos;s icon to see its suggestions.</p>
          </div>
        ) : null}
      </div>
      {doll && banner ? (
        <Paperdoll
          doll={doll}
          banner={banner}
          model={model}
          planning={open && view ? { rows, selected, select: setSelected } : null}
        />
      ) : (
        <div className="doll-alone">{model}</div>
      )}
      {row ? (
        <Suggestions
          row={row}
          close={() => {
            setSelected(null);
            document.getElementById(`gear-slot-${row.slot}`)?.focus();
          }}
        />
      ) : null}
      {open && view ? (
        <>
          <details className="notes" data-testid="twink-all">
            <summary>Every slot as a list</summary>
            <div className="twink">
              <TwinkList view={view} />
            </div>
          </details>
          <TwinkNotes view={view} />
        </>
      ) : null}
    </div>
  );
}
