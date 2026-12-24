"use client";

import { BATTLEHONED } from "@/lib/command";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { InTerminal } from "@/components/ui/InTerminal";
import { LocalCommand } from "@/components/ui/LocalCommand";
import type { Banner, DollSlot, Paperdoll as PaperdollData, TwinkCandidate, TwinkRow, TwinkView } from "@/lib/character";
import { OTHER_SIDE_NOTE, dash, handsRows, oneDecimal, sentence } from "@/lib/character";

import { AIMS, DEFAULT_CHOICE, SLOT_GROUPS, aimsOf, planTwink, sourcesOf, type TwinkChoice } from "@/lib/twinkplan";

import { ItemIcon } from "./ItemIcon";

/** A weight set's name as words: "feral_tank" reads "Feral tank". */
function setName(name: string): string {
  const words = name.replace(/_+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The report's sentences say "bracket"; a player reads "level group". */
function levelGroups(text: string): string {
  return text.replace(/\bbracket(s?)\b/g, "level group$1");
}

function gapLabel(gap: number): string {
  return `+${oneDecimal(gap).replace(/\.0$/, "")}`;
}

/** What planning adds to the gear: each slot's twink row, the chosen one, and how to choose. */
export interface Planning {
  rows: ReadonlyMap<number, TwinkRow>;
  selected: number | null;
  select: (slot: number) => void;
}

/** An unknown verdict's short word: the worn item has no score, or the slot cannot be compared. */
function uncompared(row: TwinkRow): string {
  if (row.uncounted) return "Not counted";
  return row.worn && row.worn.score === null ? "Not scored" : "Not compared";
}

function mark(row: TwinkRow): ReactNode {
  if (row.verdict === "upgrade" && row.gap !== null) return <span className="gap-chip">{gapLabel(row.gap)}</span>;
  if (row.verdict === "best") return <span className="best-chip" aria-hidden="true">✓</span>;
  return null;
}

function said(row: TwinkRow): string {
  if (row.verdict === "upgrade" && row.gap !== null) return `an item scores ${gapLabel(row.gap)} more`;
  return row.verdict === "best" ? "best listed item worn" : uncompared(row).toLowerCase();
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

/** The gear slots around the centre panel, which holds the item level. */
export function Paperdoll({
  doll,
  banner,
  planning = null,
}: {
  doll: PaperdollData;
  banner: Banner;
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
      {r.words ? <p className="muted small">{sentence(levelGroups(r.words))}</p> : null}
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

export function TwinkSummary({ view, unit = "score" }: { view: TwinkView; unit?: string }) {
  return (
    <div className="twink-summary">
      <div className="twink-bracket">
        <span className="twink-bracket-n">{dash(view.bracket)}</span>
        <span className="small muted">gear for level</span>
      </div>
      <p>
        {view.upgrades > 0 ? (
          <>
            <strong>{view.upgrades} slots</strong> can do better against the best gear for level {dash(view.bracket)}, worth <strong className="gap-total">{gapLabel(view.totalGap)}</strong> {unit} in all.
          </>
        ) : (
          <>No shown slot has a better listed item for level {dash(view.bracket)} under these choices.</>
        )}
        {view.weights ? <span className="muted"> Scored for {setName(view.weights)}.</span> : null}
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
                  <span className="muted small">{uncompared(r)}</span>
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
          <li key={n}>{levelGroups(n)}</li>
        ))}
      </ul>
    </details>
  );
}

/** The brackets the report knows: the synced one and the site's table's are on the gear, another is a command to run. */
export function BracketChoice({
  view,
  picked,
  pick,
  onGear,
  character,
}: {
  view: TwinkView;
  picked: number | null;
  pick: (b: number) => void;
  onGear: boolean;
  character: string | null;
}) {
  if (view.brackets.length === 0) return null;
  const words = [...BATTLEHONED, "char", "upgrades", "--bracket", String(picked)];
  return (
    <fieldset className="twink-choices" data-testid="bracket-choice">
      <legend>Gear for level</legend>
      <div className="twink-choice-row">
        {view.brackets.map((b) => (
          <label key={b} className="twink-choice">
            <input type="radio" name="bracket" checked={picked === b} onChange={() => { pick(b); }} />
            <span>{b}</span>
          </label>
        ))}
      </div>
      {!onGear ? (
        <div data-testid="bracket-command">
          <p className="small muted">
            The gear shows level {dash(view.bracket)}, the one your computer synced. To see the gear for level {picked},
            run the command below on your computer; its answer prints there.
          </p>
          <InTerminal>
            <LocalCommand words={character ? [...words, "--character", character] : words} label={`Plan the gear for level ${picked}`} />
            <p className="small muted">
              Add <code>--weights</code> to score with another set of weights.
            </p>
          </InTerminal>
        </div>
      ) : picked !== view.bracket ? (
        <p className="small muted" data-testid="bracket-from-table">
          The level {picked} gear comes from this site&apos;s own best-item list, which has no item sources. {OTHER_SIDE_NOTE}
        </p>
      ) : null}
    </fieldset>
  );
}

function Radios<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string;
  name: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <fieldset className="twink-choices" data-testid={`choice-${name}`}>
      <legend>{legend}</legend>
      <div className="twink-choice-row">
        {options.map((o) => (
          <label key={o.id} className="twink-choice">
            <input type="radio" name={name} checked={value === o.id} onChange={() => { onChange(o.id); }} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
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
 * The gear, with twink gaps planned in place: one link marks
 * the gaps on the slots, and a slot shows its suggestions.
 */
export function GearBoard({
  doll,
  banner,
  view,
  twinkStatus,
  character,
  others = {},
  level = null,
}: {
  doll: PaperdollData | null;
  banner: Banner | null;
  view: TwinkView | null;
  /** When the twink report was synced, or that it was not. */
  twinkStatus: ReactNode;
  character: string | null;
  /** Other brackets the site can set the worn gear against itself. */
  others?: Record<number, TwinkView>;
  level?: number | null;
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

  const [bracket, setBracket] = useState<number | null>(view?.bracket ?? null);
  const [choice, setChoice] = useState<TwinkChoice>(DEFAULT_CHOICE);
  const onGear = bracket === null || bracket === view?.bracket || others[bracket] !== undefined;
  const base = view && bracket !== null && bracket !== view.bracket && others[bracket] ? others[bracket] : view;
  const planned = base ? planTwink(base, choice, level) : null;
  // The hands as the total counts them, so the gaps on screen add up to it.
  const shown = planned ? { ...planned, rows: handsRows(planned.rows) } : null;
  const unit = AIMS.find((a) => a.id === choice.aim)?.unit ?? "score";
  const change = (part: Partial<TwinkChoice>) => {
    setChoice({ ...choice, ...part });
  };
  const rows = new Map((shown?.rows ?? []).map((r) => [r.slot, r]));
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
          {open ? "Close gear upgrades" : "Plan gear upgrades"}
        </a>
      </p>
      <div id="twink" className="twink-plan" data-testid="panel-char-twink" hidden={!open}>
        {twinkStatus}
        {view && base && shown ? (
          <div data-testid="twink">
            <TwinkSummary view={shown} unit={unit} />
            <BracketChoice view={view} picked={bracket} pick={setBracket} onGear={onGear} character={character} />
            <Radios legend="Aim for" name="aim" options={aimsOf(base)} value={choice.aim} onChange={(aim) => { change({ aim }); }} />
            <Radios legend="Get it from" name="source" options={sourcesOf(base)} value={choice.source} onChange={(source) => { change({ source }); }} />
            <Radios legend="Slots" name="slots" options={[...SLOT_GROUPS]} value={choice.slots} onChange={(slots) => { change({ slots }); }} />
            <label className="twink-choice">
              <input type="checkbox" checked={choice.now} data-testid="choice-now" onChange={(e) => { change({ now: e.target.checked }); }} />
              <span>Only what I can wear at my level now</span>
            </label>
            <p className="small muted">
              Press a slot&apos;s icon to see its suggestions. Choices re-order the few best items listed for each slot.
            </p>
            {choice.aim !== "score" ? (
              <p className="small muted" data-testid="aim-crude">
                This aim is a crude sum: it adds up the {unit} on each item, including kinds your class may not use.
                Check the item&apos;s stats before chasing it.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      {doll && banner ? (
        <Paperdoll
          doll={doll}
          banner={banner}
          planning={open && shown ? { rows, selected, select: setSelected } : null}
        />
      ) : null}
      {row ? (
        <Suggestions
          row={row}
          close={() => {
            setSelected(null);
            document.getElementById(`gear-slot-${row.slot}`)?.focus();
          }}
        />
      ) : null}
      {open && shown ? (
        <>
          <details className="notes" data-testid="twink-all">
            <summary>Every slot as a list</summary>
            <div className="twink">
              <TwinkList view={shown} />
            </div>
          </details>
          <TwinkNotes view={shown} />
        </>
      ) : null}
    </div>
  );
}
