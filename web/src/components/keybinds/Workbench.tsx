"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";

import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import { InTerminal } from "@/components/ui/InTerminal";
import { CopyButton } from "@/components/character/CopyButton";
import { ShellSwitch, useShell } from "@/components/shell/ShellSwitch";
import { LabAddonLink } from "@/components/ui/LabAddonLink";
import { NotSynced, ReportPanel, SyncedLine } from "@/components/character/ReportPanel";
import { Fold } from "@/components/character/Fold";
import {
  bindableCommand,
  commandWords,
  fullKey,
  heldLayer,
  KEY_GROUPS,
  KIND_WORDS,
  commandChoices,
  KEY_MARKS,
  keyMark,
  keyStory,
  offWords,
  spokenKey,
  LAYERS,
  layerOf,
  LENGTH_LIMIT,
  rawName,
  bodyLength,
  type CoachView,
  type FixView,
  type KeyRow,
  type LayerId,
  type MacroCheckView,
  type MacroView,
  type UnusedView,
} from "@/lib/keybinds";
import { commandWithContent, FIX_FIRST, OFTEN, type Advice, type MacroAdvice, type MacroIdea } from "@/lib/advice";
import {
  applyCommands,
  commandUnknown,
  UNKNOWN_COMMAND_WORDS,
  changeWords,
  effectiveCommand,
  keyChange,
  proposalDocument,
  proposalFileName,
  proposalProblems,
  proposalToml,
  swapChanges,
  withChange,
  withoutChange,
  type Change,
  type Scope,
} from "@/lib/proposal";
import type { KeySource } from "@/lib/characters";
import { proposalPlan, type PlanSetup } from "@/lib/plans";
import type { PageKind } from "@/lib/reports";
import { visible, visibleLines } from "@/lib/safetext";

export interface WorkbenchProps {
  /** The character folder a proposal names; null when no report says. */
  character: string | null;
  /** The reports' `<realm folder>/<character folder>`, for the commands' `--character`. */
  characterSpec: string | null;
  /** Not read since M27-14: copying another character's keys is `AddToChanges`, from the panel below. */
  sources?: KeySource[];
  keys: KeyRow[] | null;
  bindNotes: { beside: string[]; how: string[] };
  /** Drawn after what to fix first (the interrupts and defensives). */
  answers?: ReactNode;
  macros: MacroView[] | null;
  check: MacroCheckView | null;
  coach: CoachView | null;
  unused: UnusedView | null;
  /** What to deal with first (M28-07). */
  advice: Advice[];
  /** Said under "Fix first" when the whole check found nothing. */
  allClear?: ReactNode;
  /** Each macro's verdict, by `scope:id`. */
  macroAdvice: Record<string, MacroAdvice>;
  /** The text "Ask an assistant" copies, by `scope:id`. */
  assistant: Record<string, string>;
  ideas: { condition: string; ideas: MacroIdea[] } | null;
  synced: Partial<Record<PageKind, string | null>>;
  unreadable: PageKind[];
  sheetHref: string;
  /** Apply on my PC: on only with the player's own session (M26-16). */
  planSetup: PlanSetup;
}

const words = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The page's event by which a panel outside the workbench adds to its changes (M27-14). */
const ADD_EVENT = "battlehoned:add-changes";

/** A button that puts `changes` into "Your changes". */
export function AddToChanges({ changes, label, testId }: { changes: Change[]; label: string; testId: string }) {
  const [added, setAdded] = useState(false);
  return (
    <p className="small">
      <button
        type="button"
        className="button button-small"
        data-testid={testId}
        onClick={() => {
          window.dispatchEvent(new CustomEvent<Change[]>(ADD_EVENT, { detail: changes }));
          setAdded(true);
        }}
      >
        {label}
      </button>{" "}
      <span role="status" data-testid={`${testId}-said`}>
        {added ? <a href="#changes">Added to your changes: review them</a> : null}
      </span>
    </p>
  );
}

/** `withChange` for each; a new macro already in the list is not added twice. */
function addChanges(changes: Change[], added: Change[]): Change[] {
  return added.reduce((out, c) => {
    const held =
      c.op === "macro add" &&
      out.some((o) => o.op === "macro add" && o.scope === c.scope && o.name === c.name && o.body === c.body);
    return held ? out : withChange(out, c);
  }, changes);
}

export function Workbench(props: WorkbenchProps) {
  const [changes, setChanges] = useState<Change[]>([]);
  const bad = (k: PageKind) => props.unreadable.includes(k);
  const synced = (k: PageKind) => (bad(k) ? null : (props.synced[k] ?? null));
  const rows = useMemo(() => new Map((props.keys ?? []).map((r) => [r.key, r])), [props.keys]);
  useEffect(() => {
    const add = (e: Event) => {
      setChanges((now) => addChanges(now, (e as CustomEvent<Change[]>).detail));
    };
    window.addEventListener(ADD_EVENT, add);
    return () => {
      window.removeEventListener(ADD_EVENT, add);
    };
  }, []);

  return (
    <>
      <ReportPanel id="keys" title="Your keys" kind="binds list" character={props.characterSpec ?? props.character} synced={synced("binds list")} unreadable={bad("binds list")}>
        {props.keys ? <KeyMap rows={rows} notes={props.bindNotes.beside} sheetHref={props.sheetHref} changes={changes} setChanges={setChanges} /> : null}
      </ReportPanel>

      <AdvicePanel allClear={props.allClear} advice={props.advice} coach={props.coach} changes={changes} setChanges={setChanges} />

      {props.answers}

      <ChangesPanel
        character={props.character}
        characterSpec={props.characterSpec}
        planSetup={props.planSetup}
        notes={props.bindNotes.how}
        rows={rows}
        changes={changes}
        setChanges={setChanges}
      />

      <ReportPanel id="macros" title="Macros" kind="macros list" character={props.characterSpec ?? props.character} synced={synced("macros list")} unreadable={bad("macros list")}>
        {props.macros ? (
          <Macros macros={props.macros} verdicts={props.macroAdvice} assistant={props.assistant} ideas={props.ideas} changes={changes} setChanges={setChanges} />
        ) : null}
      </ReportPanel>
      <section id="macro-check" aria-label="Macro check">
        {props.check ? (
          <>
            <SyncedLine synced={synced("macros check")} kind="macros check" />
            <MacroCheck view={props.check} unused={props.unused} />
          </>
        ) : (
          <NotSynced kind="macros check" unreadable={bad("macros check")} character={props.characterSpec ?? props.character} />
        )}
      </section>

      {props.coach ? (
        <Fold id="coach" title="Everything the key coach found" single>
          <ReportPanel id="coach-report" title="What the coach found" kind="binds coach" character={props.characterSpec ?? props.character} synced={synced("binds coach")}>
            <Coach view={props.coach} changes={changes} setChanges={setChanges} />
          </ReportPanel>
        </Fold>
      ) : (
        <ReportPanel id="coach" title="What the coach found" kind="binds coach" character={props.characterSpec ?? props.character} synced={synced("binds coach")} unreadable={bad("binds coach")}>
          {null}
        </ReportPanel>
      )}

      {changes.length ? (
        <a className="kb-float no-print" href="#changes" data-testid="changes-float">
          {words(changes.length, "change")} · review
        </a>
      ) : null}
    </>
  );
}

type Edit = { changes: Change[]; setChanges: (c: Change[]) => void };

// ─── fix first ──────────────────────────────────────────────────────────────

const SHOWN_FIRST = 5;

function AdvicePanel({
  advice,
  coach,
  changes,
  setChanges,
  allClear,
}: { advice: Advice[]; coach: CoachView | null; allClear?: ReactNode } & Edit) {
  const warning = coach?.warning ?? null;
  const detail = coach?.warningDetail ?? null;
  const item = (a: Advice) => (
    <li key={a.id} className="coach-item" data-testid="advice-item">
      <p className="coach-title">
        <strong>{a.title}</strong>
      </p>
      <p className="small">{a.why}</p>
      {a.fix?.usable ? (
        <p className="coach-fix small">
          <span>Fix: {a.fix.words}</span>{" "}
          <button
            type="button"
            className="button button-small"
            data-testid="advice-fix"
            disabled={fixAdded(changes, a.fix)}
            onClick={() => {
              let next = changes;
              for (const f of a.fix?.changes ?? []) next = withChange(next, f);
              setChanges(next);
            }}
          >
            {fixAdded(changes, a.fix) ? "Added" : "Add to my changes"}
          </button>
        </p>
      ) : a.href ? (
        <p className="small">
          <a href={a.href}>Look at it</a>
        </p>
      ) : null}
    </li>
  );
  const rest = advice.slice(SHOWN_FIRST);
  // Only these two come from the combat log: without one of them, whose log it was changes nothing here.
  const fromLog = advice.some((a) => a.id.startsWith("cast-without-bind") || a.id.startsWith("frequent-on-high-cost"));
  // Said also when the rule is why a spell is not listed here.
  const unkeyed = coach?.sections.some((s) => s.id === "cast-without-bind" && s.items.length > 0) ?? false;
  return (
    <section id="advice" className="panel" aria-labelledby="advice-title" data-testid="advice">
      <h2 id="advice-title">{FIX_FIRST}</h2>
      {warning && fromLog ? (
        <p className="note small" data-testid="advice-warning">
          {warning}
        </p>
      ) : null}
      {advice.length === 0 ? (
        <>
          <p className="muted">Nothing to fix first.</p>
          {allClear}
        </>
      ) : (
        <ul className="coach-list">{advice.slice(0, SHOWN_FIRST).map(item)}</ul>
      )}
      {rest.length ? (
        <details data-testid="advice-more">
          <summary>{words(rest.length, "more thing", "more things")}</summary>
          <ul className="coach-list">{rest.map(item)}</ul>
        </details>
      ) : null}
      {unkeyed || (warning && fromLog && detail) ? (
        <details className="explain" data-testid="advice-how">
          <summary>How this works</summary>
          {warning && fromLog && detail ? <p>{detail}</p> : null}
          {unkeyed ? (
            <p>
              A spell with no key is listed here once your combat log shows {OFTEN} casts of it or more. With fewer, it may
              be an old spell or one you only tried, so it is listed only under What the coach found.
            </p>
          ) : null}
        </details>
      ) : null}
    </section>
  );
}

// ─── the keyboard map ────────────────────────────────────────────────────────

const MODIFIER_KEYS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta"]);
/** Keys that move to or press a key of the drawing: they leave the held layer up. */
const USE_KEYS: ReadonlySet<string> = new Set(["Tab", "Enter", " "]);
const TYPING =
  'input:not([type="radio"]):not([type="checkbox"]):not([type="button"]), textarea, select, [contenteditable]:not([contenteditable="false"])';

/**
 * The layer of the modifier the player is holding on their own keyboard, or
 * null. It only listens: nothing is prevented, so typing and the browser's
 * shortcuts work as before.
 */
function useHeldLayer(): LayerId | null {
  const [held, setHeld] = useState<LayerId | null>(null);
  useEffect(() => {
    const typing = (e: Event) => e.target instanceof Element && e.target.closest(TYPING) !== null;
    const down = (e: KeyboardEvent) => {
      if (typing(e)) setHeld(null);
      else if (MODIFIER_KEYS.has(e.key)) setHeld(heldLayer(e));
      // Another key with a modifier is a shortcut: back to the chosen layer.
      else if (!USE_KEYS.has(e.key)) setHeld(null);
    };
    const up = (e: KeyboardEvent) => {
      if (MODIFIER_KEYS.has(e.key)) setHeld(typing(e) ? null : heldLayer(e));
    };
    // A release the page never hears (another window, a menu) must not stick.
    const drop = () => {
      setHeld(null);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", drop);
    window.addEventListener("contextmenu", drop);
    document.addEventListener("visibilitychange", drop);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", drop);
      window.removeEventListener("contextmenu", drop);
      document.removeEventListener("visibilitychange", drop);
    };
  }, []);
  return held;
}

function KeyMap({
  rows,
  notes,
  sheetHref,
  changes,
  setChanges,
}: { rows: Map<string, KeyRow>; notes: string[]; sheetHref: string } & Edit) {
  const [chosen, setLayer] = useState<LayerId>("none");
  const held = useHeldLayer();
  const layer = held ?? chosen;
  const [selected, setSelected] = useState<string | null>(null);
  const [swapFrom, setSwapFrom] = useState<string | null>(null);
  const [said, setSaid] = useState<string>("");

  const counts = Object.fromEntries(LAYERS.map((l) => [l.id, 0])) as Record<LayerId, number>;
  for (const r of rows.values()) {
    const at = layerOf(r.key);
    if (at && r.kind !== "cleared") counts[at] += 1;
  }
  const others = [...rows.values()].filter((r) => layerOf(r.key) === null);
  // Changes to keys no report names yet (a fix's free key) are drawn too.
  const changedOnly = changes.filter((c): c is Extract<Change, { key: string }> => "key" in c && !rows.has(c.key));

  function pick(key: string) {
    if (swapFrom !== null && swapFrom !== key) {
      const a = rows.get(swapFrom);
      const b = rows.get(key);
      const ka = { key: swapFrom, command: a?.command ?? null, known: !a || a.command !== null };
      const kb = { key, command: b?.command ?? null, known: !b || b.command !== null };
      const unknown = [ka, kb].find((k) => commandUnknown(k, changes));
      const next = unknown ? null : swapChanges(changes, ka, kb);
      if (unknown) {
        setSaid(
          `${visible(ka.key)} and ${visible(kb.key)} cannot be swapped: ${visible(unknown.key)} is bound, but ${UNKNOWN_COMMAND_WORDS}.`,
        );
      } else if (next) {
        setChanges(next);
        setSaid(`Swapped ${visible(swapFrom)} and ${visible(key)}: two changes added.`);
      } else {
        setSaid(`${visible(swapFrom)} and ${visible(key)} cannot be swapped here: one holds no command a proposal can bind.`);
      }
      setSwapFrom(null);
      setSelected(key);
      return;
    }
    setSwapFrom(null);
    setSaid("");
    setSelected(selected === key ? null : key);
  }

  return (
    <div className="kb" data-testid="keymap">
      <div className="seg" role="group" aria-label="Modifier layer">
        {LAYERS.map((l) => (
          <button
            key={l.id}
            type="button"
            className="seg-btn"
            aria-pressed={layer === l.id}
            data-testid={`layer-${l.id}`}
            onClick={() => {
              setLayer(l.id);
            }}
          >
            {l.label}
            <span className="seg-n">{counts[l.id]}</span>
          </button>
        ))}
      </div>
      {swapFrom !== null ? (
        <p className="kb-swap-say" role="status" data-testid="swap-say">
          Pick the key to swap with {visible(swapFrom)}.{" "}
          <button
            type="button"
            className="linkish"
            onClick={() => {
              setSwapFrom(null);
            }}
          >
            Cancel
          </button>
        </p>
      ) : null}
      {said ? (
        <p className="small" role="status" data-testid="keymap-said">
          {said}
        </p>
      ) : null}

      <div className="kb-groups">
        {KEY_GROUPS.map((g) => (
          <div key={g.id} className={`kb-group kb-${g.id}`}>
            <h3>{g.title}</h3>
            <div className="kb-scroll">
              {g.rows.map((row, ri) => (
                <div key={ri} className="kb-row">
                  {row.map((cap, ci) => {
                    if (!cap) return <span key={`gap-${ci}`} className="kb-gap" aria-hidden="true" />;
                    const key = fullKey(layer, cap.key);
                    return (
                      <KeyCap
                        key={cap.key}
                        full={key}
                        label={cap.label}
                        width={cap.width}
                        row={rows.get(key) ?? null}
                        change={keyChange(changes, key)}
                        selected={selected === key}
                        swapping={swapFrom === key}
                        onPick={pick}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {selected !== null ? (
        <KeyDetail
          key={selected}
          keyName={selected}
          row={rows.get(selected) ?? null}
          rows={rows}
          changes={changes}
          setChanges={setChanges}
          onSwap={() => {
            setSwapFrom(selected);
            setSaid("");
          }}
          onClose={() => {
            setSelected(null);
          }}
        />
      ) : (
        <p className="muted small">Pick a key to see it or change it.</p>
      )}
      <Legend />

      {others.length || changedOnly.length ? (
        <div className="kb-others" data-testid="other-keys">
          <h3>Keys the drawing does not hold</h3>
          <ul>
            {others.map((r) => (
              <li key={r.key}>
                <button type="button" className={`kb-chip kind-${r.kind}`} data-testid={`other-${r.keyShown}`} title={rawName(r.command)} onClick={() => {
                  pick(r.key);
                }}>
                  <span className="kbd">{r.keyShown}</span> {r.what || r.commandShown}
                </button>
                {keyChange(changes, r.key) ? <span className="kb-changed-tag">changed</span> : null}
              </li>
            ))}
            {changedOnly.map((c) => (
              <li key={c.key}>
                <span className="kbd">{visible(c.key)}</span>{" "}
                <span className="kb-changed-tag" title={rawName(c.op === "bind" ? c.command : null)}>{changeWords(c, commandWords)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="small">
        <a href={sheetHref} data-testid="sheet-link">
          Print a cheat sheet
        </a>
      </p>
      <details className="explain">
        <summary>How this works</summary>
        <p>
          Hold Shift, Ctrl or Alt on your keyboard to see that layer. Keys the drawing does not hold are chords of two or
          more modifiers, Cmd (Meta), a left or right modifier, and keys not drawn. The cheat sheet shows your keys as they
          are saved: your changes are not on it until you apply them.
        </p>
      </details>
      {notes.length ? (
        <ul className="char-notes small muted">
          {notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Legend() {
  const kinds: (keyof typeof KIND_WORDS)[] = ["spell", "macro", "item", "button", "command", "cleared", "free"];
  return (
    <ul className="kb-legend" aria-label="Colours">
      {kinds.map((k) => (
        <li key={k}>
          <span className={`kb-swatch kind-${k}`} aria-hidden="true" />
          {/* The full sentence is the detail's: the legend says what is drawn on the key. */}
          {k === "cleared" ? "off" : KIND_WORDS[k]}
        </li>
      ))}
      {Object.values(KEY_MARKS).map((m) => (
        <li key={m.word}>
          <span aria-hidden="true">{m.sign}</span>
          {m.legend}
        </li>
      ))}
      <li>
        <span className="kb-swatch kb-swatch-changed" aria-hidden="true" />
        your change
      </li>
    </ul>
  );
}

function KeyCap({
  full,
  label,
  width,
  row,
  change,
  selected,
  swapping,
  onPick,
}: {
  full: string;
  label: string;
  width?: string;
  row: KeyRow | null;
  change: Change | null;
  selected: boolean;
  swapping: boolean;
  onPick: (key: string) => void;
}) {
  const kind = row ? row.kind : "free";
  const what = change ? (change.op === "bind" ? commandWords(change.command) : "unbound") : row ? row.what || row.commandShown : "";
  const mark = change || !row ? null : keyMark(row);
  const said = `${visible(full)}: ${change ? `${what || KIND_WORDS.free} (your change)` : spokenKey(row, what)}`;
  const raw = rawName(change ? (change.op === "bind" ? change.command : null) : row?.command);
  return (
    <button
      type="button"
      className={`kb-key kind-${kind}${width ? ` ${width}` : ""}${change ? " changed" : ""}${selected ? " selected" : ""}${swapping ? " swapping" : ""}`}
      aria-pressed={selected}
      aria-label={said}
      title={raw ? `${said} [${raw}]` : said}
      data-testid={`key-${full}`}
      onClick={() => {
        onPick(full);
      }}
    >
      <span className="kb-cap">{label}</span>
      <span className="kb-what">{what}</span>
      {mark ? (
        <span className="kb-mark" aria-hidden="true">
          {mark.sign}
        </span>
      ) : null}
    </button>
  );
}

function KeyDetail({
  keyName,
  row,
  rows,
  changes,
  setChanges,
  onSwap,
  onClose,
}: {
  keyName: string;
  row: KeyRow | null;
  rows: Map<string, KeyRow>;
  onSwap: () => void;
  onClose: () => void;
} & Edit) {
  // The commands a key may be bound to: the bindable ones the reports name.
  const commands = useMemo(() => {
    const all = new Set<string>();
    for (const r of rows.values()) if (r.command && bindableCommand(r.command)) all.add(r.command);
    return [...all];
  }, [rows]);
  const holds = useMemo(() => {
    const out = new Map<string, string>();
    for (const r of rows.values()) if (r.command && r.what) out.set(r.command, r.what);
    return out;
  }, [rows]);
  const [target, setTarget] = useState<string>("");
  const [typed, setTyped] = useState("");
  const change = keyChange(changes, keyName);
  const current = effectiveCommand(row?.command ?? null, changes, keyName);
  const editable = row ? row.editable : true;
  // Bound, by the coach's spell list, to a command the reports do not give.
  const unknown = row ? commandUnknown({ key: keyName, command: row.command, known: row.command !== null }, changes) : false;
  const shown = visible(keyName);
  const groups = commandChoices(commands, (c) => commandWithContent(c, holds.get(c)), typed, target);
  const found = groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <div className="kb-detail" data-testid="key-detail" aria-live="polite">
      <div className="kb-detail-head">
        <h3>
          <span className="kbd">{shown}</span>
          {row && keyMark(row) ? (
            <span className="small muted" data-testid="key-mark">
              {" "}
              {keyMark(row)?.sign} {keyMark(row)?.word}
            </span>
          ) : null}
        </h3>
        <button type="button" className="linkish" onClick={onClose}>
          Close
        </button>
      </div>
      {row ? (
        <dl className="kb-facts">
          <dt>Holds</dt>
          <dd data-testid="key-holds" title={rawName(row.command)}>
            {row.kind === "cleared" ? (
              offWords(row)
            ) : (
              <>
                {row.what || row.commandShown || "—"}
                {/* "macro OhShit" already says what it is. */}
                {row.kind === "macro" ? null : <span className="muted"> ({KIND_WORDS[row.kind]})</span>}
              </>
            )}
          </dd>
          {row.command !== null && row.kind !== "cleared" ? (
            <>
              <dt>Command</dt>
              <dd title={rawName(row.command)}>{commandWords(row.command)}</dd>
            </>
          ) : null}
        </dl>
      ) : (
        <p className="muted">
          This key is not in the saved file. The game leaves its own defaults out of that file, so the key may still do
          something.
        </p>
      )}
      {row && keyStory(row) ? (
        <p className="small" data-testid="key-story">
          {keyStory(row)}
        </p>
      ) : null}
      {change ? (
        <p className="kb-your-change" data-testid="key-change">
          Your change: {changeWords(change, commandWords)}.{" "}
          <button
            type="button"
            className="linkish"
            onClick={() => {
              setChanges(withoutChange(changes, change));
            }}
          >
            Undo
          </button>
        </p>
      ) : null}
      {!editable ? (
        <p className="warn small" data-testid="key-not-editable">
          This key&apos;s name holds characters that are shown as codes; it cannot be changed here.
        </p>
      ) : (
        <div className="kb-actions">
          <label className="kb-bind">
            <span>Find a command</span>
            <input
              type="search"
              value={typed}
              data-testid="bind-find"
              onChange={(e) => {
                setTyped(e.target.value);
              }}
            />
          </label>
          <label className="kb-bind">
            <span>Bind to</span>
            <select
              value={target}
              data-testid="bind-select"
              onChange={(e) => {
                setTarget(e.target.value);
              }}
            >
              <option value="">{typed.trim() ? `${words(found, "command")} found…` : "a command…"}</option>
              {groups.map((g) => (
                <optgroup key={g.group} label={g.group}>
                  {g.items.map((c) => (
                    <option key={c.command} value={c.command} title={rawName(c.command)}>
                      {c.words}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button button-ghost button-small"
            disabled={!target || target === current}
            data-testid="bind"
            onClick={() => {
              setChanges(withChange(changes, { op: "bind", key: keyName, command: target }));
            }}
          >
            Bind
          </button>
          <button
            type="button"
            className="button button-ghost button-small"
            disabled={current === null || unknown}
            data-testid="unbind"
            onClick={() => {
              setChanges(withChange(changes, { op: "unbind", key: keyName }));
            }}
          >
            Unbind
          </button>
          <button
            type="button"
            className="button button-ghost button-small"
            data-testid="swap"
            disabled={unknown}
            onClick={onSwap}
          >
            Swap with…
          </button>
          {unknown ? (
            <p className="small warn kb-unknown" data-testid="key-unknown">
              This key is bound, but {UNKNOWN_COMMAND_WORDS}: it cannot be unbound or swapped here, and a copy leaves it
              alone. Binding it to a command replaces what is on it. To get it: log in on this character with the
              Battlehoned addon, log out, and let the app sync.
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

// ─── the coach ───────────────────────────────────────────────────────────────

function fixAdded(changes: Change[], fix: FixView): boolean {
  return fix.changes.every((f) => {
    const c = keyChange(changes, f.key);
    if (!c) return false;
    return f.op === "bind" ? c.op === "bind" && c.command === f.command : c.op === "unbind";
  });
}

/** A note that names a command's option belongs with the commands. */
const NAMES_OPTION = /(^|\s)--[a-z]/;

function Coach({ view, changes, setChanges }: { view: CoachView } & Edit) {
  const notes = [...view.caveats, ...view.notes];
  const terminal = notes.filter((n) => NAMES_OPTION.test(n));
  const plain = notes.filter((n) => !NAMES_OPTION.test(n));
  return (
    <div className="coach" data-testid="coach">
      <p>
        <strong data-testid="coach-count">{words(view.findings, "finding")}</strong>
        {view.log ? (
          <>
            {" "}
            · from <span className="mono">{view.log}</span>
            {view.casts !== null ? `, ${words(view.casts, "cast")} of yours` : ""}
          </>
        ) : null}
      </p>
      {view.warning ? (
        <p className="note" data-testid="coach-warning">
          {view.warning}
        </p>
      ) : null}
      {view.recordError ? <p className="warn">{view.recordError}</p> : null}
      {view.recordError ? <LabAddonLink /> : null}
      {view.sections.map((s) => (
        <section key={s.id} className="coach-section" data-testid={`coach-${s.id}`}>
          <h3>
            {s.title} <span className="seg-n">{s.items.length}</span>
          </h3>
          <p className="muted small">{s.about}</p>
          {s.items.length === 0 ? (
            <p className="muted small">None found.</p>
          ) : (
            <ul className="coach-list">
              {s.items.map((item) => (
                <li key={item.id} className="coach-item" data-testid="coach-item">
                  <p className="coach-title">
                    <strong>{item.title}</strong>
                    {item.keys.map((k) => (
                      <span key={k} className="kbd">
                        {k}
                      </span>
                    ))}
                  </p>
                  <p className="small">{item.detail}</p>
                  {item.fix ? (
                    <p className="coach-fix small">
                      <span>Fix: {item.fix.words}</span>{" "}
                      {item.fix.usable ? (
                        <button
                          type="button"
                          className="button button-ghost button-small"
                          disabled={fixAdded(changes, item.fix)}
                          data-testid="add-fix"
                          onClick={() => {
                            let next = changes;
                            for (const f of item.fix?.changes ?? []) next = withChange(next, f);
                            setChanges(next);
                          }}
                        >
                          {fixAdded(changes, item.fix) ? "Added" : "Add to my changes"}
                        </button>
                      ) : (
                        <span className="warn">this fix names a key or command a proposal cannot</span>
                      )}
                    </p>
                  ) : item.noFix ? (
                    <p className="muted small">No fix: {item.noFix}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      {view.cannotJudge.length ? (
        <div data-testid="coach-cannot-judge">
          <h3>Could not judge</h3>
          <ul className="small">
            {view.cannotJudge.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {plain.length || view.warningDetail ? (
        <details className="explain">
          <summary>How this works</summary>
          {view.warningDetail ? <p>{view.warningDetail}</p> : null}
          <ul>
            {plain.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {terminal.length ? (
        <InTerminal>
          <ul className="small muted">
            {terminal.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </InTerminal>
      ) : null}
    </div>
  );
}

// ─── macros ──────────────────────────────────────────────────────────────────

function macroChange(changes: Change[], m: { scope: Scope; id: string }): Change | null {
  return (
    changes.find((c) => (c.op === "macro set" || c.op === "macro remove") && c.scope === m.scope && c.id === m.id) ?? null
  );
}

const VERDICT: Record<MacroAdvice["level"], string> = {
  broken: "may not work",
  better: "could be better",
  unsure: "cannot be checked",
  fine: "looks fine",
  unchecked: "not checked",
};
const ORDER: MacroAdvice["level"][] = ["broken", "better", "unsure", "unchecked", "fine"];

const FIRST_MACROS = 3;

function Macros({
  macros,
  verdicts,
  assistant,
  ideas,
  changes,
  setChanges,
}: {
  macros: MacroView[];
  verdicts: Record<string, MacroAdvice>;
  assistant: Record<string, string>;
  ideas: { condition: string; ideas: MacroIdea[] } | null;
} & Edit) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const levelOf = (m: MacroView) => verdicts[`${m.scope}:${m.id}`]?.level ?? "unchecked";
  const flagged = macros.filter((m) => levelOf(m) === "broken" || levelOf(m) === "better").length;
  const [all, setAll] = useState(false);
  const ordered = [...macros].sort((a, b) => ORDER.indexOf(levelOf(a)) - ORDER.indexOf(levelOf(b)));
  // With something to look at: those. With nothing: the first few, the rest a press away.
  const shown = ordered.filter(
    (m, i) =>
      all ||
      (flagged ? levelOf(m) === "broken" || levelOf(m) === "better" : i < FIRST_MACROS) ||
      macroChange(changes, m) !== null,
  );
  const added = changes.filter((c): c is Extract<Change, { op: "macro add" }> => c.op === "macro add");
  const account = macros.filter((m) => m.scope === "account").length;
  return (
    <div className="macros" data-testid="macros">
      <p>
        <strong>{words(macros.length - account, "character macro")}</strong> · <strong>{words(account, "account macro")}</strong>
      </p>
      {flagged ? (
        <div className="seg" role="group" aria-label="Which macros">
          <button type="button" className="seg-btn" aria-pressed={!all} data-testid="macros-flagged" onClick={() => { setAll(false); }}>
            Needs a look <span className="seg-n">{flagged}</span>
          </button>
          <button type="button" className="seg-btn" aria-pressed={all} data-testid="macros-all" onClick={() => { setAll(true); }}>
            All <span className="seg-n">{macros.length}</span>
          </button>
        </div>
      ) : macros.length > FIRST_MACROS ? (
        <p>
          <button
            type="button"
            className="button button-ghost button-small"
            aria-pressed={all}
            data-testid="macros-all"
            onClick={() => {
              setAll(!all);
            }}
          >
            {all ? "Show fewer" : `All ${macros.length}`}
          </button>
        </p>
      ) : null}
      <ul className="macro-list">
        {shown.map((m) => {
          const at = `${m.scope}:${m.id}`;
          const verdict = verdicts[at];
          const ask = assistant[at];
          const suggestion = verdict?.suggestion ?? null;
          const change = macroChange(changes, m);
          const isEditing = editing === at;
          const len = isEditing ? bodyLength(draft).characters : m.characters;
          return (
            <li key={at} className={`macro${change ? " changed" : ""}`} data-testid="macro">
              <div className="macro-head">
                <span className={`badge badge-${m.scope}`}>{m.scope}</span>
                <strong className="macro-name" data-testid="macro-name">
                  {m.nameShown.trim() ? m.nameShown : <span className="muted">(no name)</span>}
                </strong>
                <span className="muted small mono">{m.idShown}</span>
                {m.onNoBar ? <span className="badge badge-provisional">on no bar</span> : null}
              </div>
              {isEditing ? (
                <label className="macro-edit">
                  <span className="small muted">The macro&apos;s text</span>
                  <textarea
                    value={draft}
                    rows={Math.min(10, Math.max(3, draft.split("\n").length + 1))}
                    data-testid="macro-textarea"
                    onChange={(e) => {
                      setDraft(e.target.value);
                    }}
                  />
                </label>
              ) : m.bodyShown !== null ? (
                <pre className="macro-body mono" data-testid="macro-body">
                  {change?.op === "macro set" ? visibleLines(change.body) : m.bodyShown}
                </pre>
              ) : (
                <p className="muted small">Its text is not synced: the companion sends the {m.scope === "account" ? "character's" : "account's"} macros list.</p>
              )}
              <p className={`small ${len !== null && len > LENGTH_LIMIT ? "warn" : "muted"}`} data-testid="macro-length">
                {len ?? "?"} of {LENGTH_LIMIT} characters{m.complete ? "" : " · the file ended inside this macro"}
              </p>
              {verdict && verdict.level !== "unchecked" ? (
                <p className={`small macro-verdict verdict-${verdict.level}`} data-testid="macro-verdict">
                  {VERDICT[verdict.level]}
                </p>
              ) : null}
              {verdict?.problems.length ? (
                <>
                  <ul className="macro-findings small">
                    {verdict.problems.map((p, i) => (
                      <li key={i}>{p.words}</li>
                    ))}
                  </ul>
                  <details className="small muted">
                    <summary>Why</summary>
                    <ul>
                      {verdict.problems.map((p, i) => (
                        <li key={i}>{p.detail}</li>
                      ))}
                    </ul>
                  </details>
                </>
              ) : null}
              {suggestion && !isEditing ? (
                <p className="small">
                  <button
                    type="button"
                    className="button button-small"
                    data-testid="macro-suggestion"
                    disabled={change !== null}
                    onClick={() => {
                      setChanges(withChange(changes, { op: "macro set", scope: m.scope, id: m.id, body: suggestion.body, name: m.name }));
                    }}
                  >
                    Fix it: {suggestion.words}
                  </button>
                </p>
              ) : null}
              {change ? (
                <p className="kb-your-change small" data-testid="macro-change">
                  Your change: {changeWords(change)}.{" "}
                  <button
                    type="button"
                    className="linkish"
                    onClick={() => {
                      setChanges(withoutChange(changes, change));
                    }}
                  >
                    Undo
                  </button>
                </p>
              ) : null}
              <div className="macro-actions">
                {isEditing ? (
                  <>
                    <button
                      type="button"
                      className="button button-small"
                      data-testid="macro-save"
                      disabled={draft === m.body}
                      onClick={() => {
                        setChanges(withChange(changes, { op: "macro set", scope: m.scope, id: m.id, body: draft, name: m.name }));
                        setEditing(null);
                      }}
                    >
                      Keep this change
                    </button>
                    <button
                      type="button"
                      className="button button-ghost button-small"
                      onClick={() => {
                        setEditing(null);
                      }}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    {m.body !== null && m.safe && m.addressable ? (
                      <button
                        type="button"
                        className="button button-ghost button-small"
                        data-testid="macro-edit"
                        onClick={() => {
                          setEditing(at);
                          setDraft(change?.op === "macro set" ? change.body : (m.body ?? ""));
                        }}
                      >
                        Edit
                      </button>
                    ) : m.body !== null && !m.safe ? (
                      <span className="small warn" data-testid="macro-not-editable">
                        Not editable here: its text holds characters that are shown as codes.
                      </span>
                    ) : null}
                    {m.body !== null ? (
                      // A line feed inside one of its lines makes it unsafe: then even the line breaks are refused.
                      <CopyButton text={m.body} allowNewlines={m.safe} testId="macro-copy" />
                    ) : null}
                    {ask ? <CopyButton text={ask} label="Ask an assistant" allowNewlines testId="macro-ask" /> : null}
                    {/* Another character may have an account macro on a bar: "on none of these" is no reason to remove it. */}
                    {m.addressable && !(m.scope === "account" && m.onNoBar) ? (
                      <button
                        type="button"
                        className="button button-ghost button-small"
                        data-testid="macro-remove"
                        disabled={change?.op === "macro remove"}
                        onClick={() => {
                          setChanges(withChange(changes, { op: "macro remove", scope: m.scope, id: m.id, name: m.name }));
                        }}
                      >
                        Remove
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            </li>
          );
        })}
        {added.map((c, i) => (
          <li key={`new-${i}`} className="macro changed" data-testid="macro-new">
            <div className="macro-head">
              <span className={`badge badge-${c.scope}`}>{c.scope}</span>
              <strong>{visible(c.name)}</strong>
              <span className="badge badge-provisional">new</span>
            </div>
            <pre className="macro-body mono">{visibleLines(c.body)}</pre>
            <button
              type="button"
              className="linkish small"
              onClick={() => {
                setChanges(withoutChange(changes, c));
              }}
            >
              Undo
            </button>
          </li>
        ))}
      </ul>
      {ideas?.ideas.length ? (
        <div data-testid="macro-ideas">
          <h3>Macros you could add</h3>
          <p className="muted small">Add one only for a spell you cast on a target, then drag it to a bar in the game.</p>
          <details className="explain">
            <summary>How this works</summary>
            <p>
              Your macros use <code>{ideas.condition}</code>. You cast these spells often and no macro names them.
            </p>
          </details>
          <ul className="no-bar-list">
            {ideas.ideas.map((i) => {
              const held = added.some((c) => c.name === i.name && c.body === i.body);
              return (
                <li key={i.name}>
                  <span>
                    {i.nameShown} <span className="muted small">({words(i.casts, "cast")})</span>
                  </span>
                  <button
                    type="button"
                    className="button button-ghost button-small"
                    data-testid="macro-idea"
                    disabled={held}
                    onClick={() => {
                      setChanges([...changes, { op: "macro add", scope: "character", name: i.name, body: i.body }]);
                    }}
                  >
                    {held ? "Added" : "Add"}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {Object.keys(assistant).length ? (
        <details className="explain">
          <summary>How this works</summary>
          <p>
            “Ask an assistant” copies the macro, what was found and your spell list. Paste it into the assistant you use,
            then put its answer in with Edit.
          </p>
        </details>
      ) : null}
      <NewMacro changes={changes} setChanges={setChanges} />
    </div>
  );
}

function NewMacro({ changes, setChanges }: Edit) {
  const [scope, setScope] = useState<Scope>("character");
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const n = bodyLength(body).characters;
  return (
    <details className="macro-new-form" data-testid="macro-add-form">
      <summary>Add a macro</summary>
      <div className="macro-new-fields">
        <label>
          <span>For</span>
          <select
            value={scope}
            onChange={(e) => {
              setScope(e.target.value === "account" ? "account" : "character");
            }}
          >
            <option value="character">this character</option>
            <option value="account">every character of the account</option>
          </select>
        </label>
        <label>
          <span>Name</span>
          <input
            value={name}
            maxLength={16}
            data-testid="macro-add-name"
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </label>
        <label className="macro-edit">
          <span>Text</span>
          <textarea
            value={body}
            rows={4}
            data-testid="macro-add-body"
            onChange={(e) => {
              setBody(e.target.value);
            }}
          />
        </label>
        <p className={`small ${n > LENGTH_LIMIT ? "warn" : "muted"}`}>
          {n} of {LENGTH_LIMIT} characters
        </p>
        <button
          type="button"
          className="button button-small"
          disabled={!name || !body}
          data-testid="macro-add"
          onClick={() => {
            setChanges([...changes, { op: "macro add", scope, name, body }]);
            setName("");
            setBody("");
          }}
        >
          Add to my changes
        </button>
      </div>
    </details>
  );
}

/** What the check covered and could not judge; each finding sits on its macro above. */
function MacroCheck({ view, unused }: { view: MacroCheckView; unused: UnusedView | null }) {
  const cannot = [...view.cannotJudge];
  return (
    <details className="small muted" data-testid="macro-check">
      <summary>
        Macro check: <span data-testid="macro-check-count">{words(view.total, "finding")}</span> in{" "}
        {words(view.findings.length, "macro")}
      </summary>
      {view.recordError ? <p className="warn">{view.recordError}</p> : null}
      {view.recordError || unused?.cannotJudge.length ? <LabAddonLink /> : null}
      {unused && unused.atLeast !== null && !unused.macros.length ? (
        <p>
          At least <strong data-testid="no-bar-at-least">{unused.atLeast}</strong> macros are on no action bar, but the
          check cannot say which.
        </p>
      ) : null}
      {cannot.length ? (
        <>
          <p>Could not judge:</p>
          <ul data-testid="macro-cannot-judge">
            {cannot.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </>
      ) : null}
      <p>Length: {view.lengthUnit}.</p>
      <ul>
        {view.notes.map((n, i) => (
          <li key={i}>{n}</li>
        ))}
      </ul>
    </details>
  );
}

// ─── your changes and the proposal file ──────────────────────────────────────

function ChangesPanel({
  character,
  characterSpec,
  planSetup,
  notes,
  rows,
  changes,
  setChanges,
}: {
  character: string | null;
  characterSpec: string | null;
  planSetup: PlanSetup;
  notes: string[];
  rows: Map<string, KeyRow>;
} & Edit) {
  // Whether a cleared line overrides a default the file never listed is not confirmed.
  const mayReturn = changes.flatMap((c) => (c.op === "unbind" && rows.get(c.key)?.inGameOnly ? [visible(c.key)] : []));
  const problems = proposalProblems(character, changes);
  const ready = changes.length > 0 && problems.length === 0 && character !== null;
  const text = ready && character ? proposalToml(proposalDocument(character, changes)) : "";
  const file = character ? proposalFileName(character) : "character-keybinds.toml";
  const both = applyCommands(changes, file, characterSpec);
  const shell = useShell();
  const commands = both && shell === "powershell" ? both.powershell : both;

  function download() {
    const blob = new Blob([text], { type: "application/toml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  return (
    <section id="changes" className="panel kb-changes" aria-labelledby="changes-title" data-testid="changes">
      <header className="report-head">
        <h2 id="changes-title">Your changes</h2>
        {changes.length ? (
          <div className="report-actions">
            <button
              type="button"
              className="button button-ghost button-small"
              data-testid="changes-clear"
              onClick={() => {
                setChanges([]);
              }}
            >
              Clear all
            </button>
          </div>
        ) : null}
      </header>
      <p className="muted small">Nothing in the game changes until you apply it.</p>
      <details className="explain" data-testid="changes-how">
        <summary>How this works</summary>
        <p>
          Each edit is a line below; together they make one proposal. Apply on my PC has your computer apply it as soon as
          the game is closed, without asking again; or download the file and apply it with battlehoned, which asks first.
          Either way battlehoned checks it against your character and takes a snapshot first, so every file can be put back.
        </p>
        {notes.map((n) => (
          <p key={n}>{n}</p>
        ))}
      </details>
      {changes.length === 0 ? (
        <p data-testid="changes-none">No changes yet: bind, unbind or swap a key, edit a macro, or add a coach&apos;s fix.</p>
      ) : (
        <ol className="change-list" data-testid="change-list">
          {changes.map((c, i) => (
            <li key={i} data-testid="change">
              <span title={rawName(c.op === "bind" ? c.command : null)}>{changeWords(c, commandWords)}</span>
              <button
                type="button"
                className="linkish small"
                aria-label={`Remove this change: ${changeWords(c, commandWords)}`}
                onClick={() => {
                  setChanges(withoutChange(changes, c));
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ol>
      )}
      {mayReturn.length ? (
        <p className="note small" data-testid="unbind-default">
          After you unbind {mayReturn.join(", ")}, the game may put its default back.
        </p>
      ) : null}
      {changes.length && problems.length ? (
        <ul className="warn small" data-testid="changes-problems">
          {problems.map((p, i) => (
            <li key={i}>
              {p.index !== null ? `Change ${p.index + 1}: ` : ""}
              {p.text}
            </li>
          ))}
        </ul>
      ) : null}
      {ready ? (
        <div className="proposal" data-testid="proposal">
          <div className="proposal-actions">
            <button type="button" className="button" data-testid="proposal-download" onClick={download}>
              Download {file}
            </button>
            <ApplyOnMyPc key={text} setup={planSetup} plan={proposalPlan(characterSpec, character, changes)} />
          </div>
          {commands ? (
            <InTerminal>
              <p className="small">With the game closed:</p>
              <ShellSwitch />
              <ol className="proposal-steps small">
                <li>
                  Check it (writes nothing): <code data-testid="command-check" data-shell={shell}>{commands.check}</code>{" "}
                  <CopyButton text={commands.check} label="Copy" testId="copy-check" />
                </li>
                <li>
                  Apply it: <code data-testid="command-apply" data-shell={shell}>{commands.apply}</code>{" "}
                  <CopyButton text={commands.apply} label="Copy" testId="copy-apply" />
                </li>
              </ol>
            </InTerminal>
          ) : (
            <p className="small warn" data-testid="commands-none">
              The reports name this character in a way a command cannot carry: apply the file with battlehoned binds coach
              --apply and pick the character with --character.
            </p>
          )}
          <details>
            <summary className="small">The file</summary>
            <pre className="mono proposal-text" data-testid="proposal-text">
              {visibleLines(text)}
            </pre>
          </details>
        </div>
      ) : null}
    </section>
  );
}
