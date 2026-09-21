"use client";

import { useId, useMemo, useState } from "react";

import type { Sequence } from "@gse/core";

import {
  buildClickSimulation,
  CLICK_RATE_OPTIONS_MS,
  DEFAULT_CLICK_RATE_MS,
} from "@/lib/editor/click-simulator";

const MIN_LEVEL = 1;
const MAX_LEVEL = 80;
const DEFAULT_LEVEL = 80;

export interface ClickSimulatorProps {
  /** The working sequence body — the same model the editor holds. */
  body: Sequence;
  /** The version whose compiled clicks are walked. */
  versionKey: number;
  /** The game version the spell-knowledge check is read at (for display). */
  gameVersion: string;
  /**
   * The spell ids the character knows at a level, or `undefined` when the
   * class is unknown (a Global sequence, or no `SpecID`). Injected so the view
   * has no game-data import of its own; the workspace wires the real resolver.
   * When `undefined`, no line is graded dormant and the disclosure says so.
   */
  knownSpellsAt?: (level: number) => ReadonlySet<number>;
  /**
   * The stored click rate to start from (M9-05, ms per click). `undefined` keeps
   * the GSE default; a value arriving later (the local preference loads async)
   * seeds the select once. Local-first (ADR-0006); no account.
   */
  clickRateMs?: number;
  /** Persist the chosen click rate (M9-05). Called on every change. */
  onClickRateChange?(clickRateMs: number): void;
}

/**
 * The click-simulator view (M2-06): pick a level and a click rate, then see —
 * per click — the macro lines the button attempts, with the dormant lines (a
 * `/cast` of a spell not learned at the level, silently skipped) highlighted,
 * and the honest disclosure of what the walk does not and cannot model.
 *
 * Every number and the walk itself come from `@gse/core` (`compile()` +
 * `simulate()`); this component only picks the inputs and lays out the output.
 * Nothing here says or implies a sequence reacts to combat — GSE cannot, and
 * the `notModelled` list is the honest surface of that fact.
 */
export function ClickSimulator({
  body,
  versionKey,
  gameVersion,
  knownSpellsAt,
  clickRateMs: initialClickRateMs,
  onClickRateChange,
}: ClickSimulatorProps) {
  const [level, setLevel] = useState<number>(DEFAULT_LEVEL);
  const [clickRateMs, setClickRateMs] = useState<number>(
    initialClickRateMs ?? DEFAULT_CLICK_RATE_MS,
  );
  const levelId = useId();
  const clickRateId = useId();

  // Seed the select from the stored preference once it loads (M9-05). The
  // preference loads asynchronously, so it may arrive after mount; apply it a
  // single time (React's "adjust state while rendering" pattern, not an effect)
  // and then leave the player's choice alone.
  const [rateRestored, setRateRestored] = useState(initialClickRateMs !== undefined);
  if (!rateRestored && initialClickRateMs !== undefined) {
    setClickRateMs(initialClickRateMs);
    setRateRestored(true);
  }

  const changeClickRate = (next: number) => {
    setClickRateMs(next);
    onClickRateChange?.(next);
  };

  const knownSpells = useMemo(
    () => (knownSpellsAt ? knownSpellsAt(level) : undefined),
    [knownSpellsAt, level],
  );

  const simulation = useMemo(
    () => buildClickSimulation(body, versionKey, { level, clickRateMs, knownSpells }),
    [body, versionKey, level, clickRateMs, knownSpells],
  );

  return (
    <section
      aria-label="Click simulator"
      data-testid="click-simulator"
      className="flex flex-col gap-4"
    >
      <div>
        <h3 className="text-sm font-semibold tracking-wide text-fg-muted uppercase">
          Click simulator
        </h3>
        <p className="mt-1 text-xs text-fg-muted">
          A dry run of the compiled clicks for this version. It shows what the one button attempts
          on each press — it does not run the game. Spell knowledge is read from WoW {gameVersion}.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={levelId} className="text-xs font-medium text-fg-muted">
            Character level
          </label>
          <input
            id={levelId}
            data-testid="sim-level"
            type="number"
            min={MIN_LEVEL}
            max={MAX_LEVEL}
            value={level}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (Number.isFinite(next)) {
                setLevel(Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.trunc(next))));
              }
            }}
            className="rounded-md border border-line bg-background px-2 py-1 text-sm text-fg"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={clickRateId} className="text-xs font-medium text-fg-muted">
            Click rate
          </label>
          <select
            id={clickRateId}
            data-testid="sim-click-rate"
            value={clickRateMs}
            onChange={(event) => changeClickRate(Number(event.target.value))}
            className="rounded-md border border-line bg-background px-2 py-1 text-sm text-fg"
          >
            {CLICK_RATE_OPTIONS_MS.map((ms) => (
              <option key={ms} value={ms}>
                {ms} ms per click{ms === DEFAULT_CLICK_RATE_MS ? " (GSE default)" : ""}
              </option>
            ))}
          </select>
          <p className="text-xs text-fg-muted">
            A faster rate expands each Pause into more blank clicks.
          </p>
        </div>
      </div>

      {!knownSpellsAt ? (
        <p
          data-testid="sim-no-spec"
          className="rounded-md border border-warning/60 bg-surface p-2 text-xs text-warning"
        >
          This sequence has no class or spec set, so spell knowledge is not checked — no line is
          shown as dormant. Set a spec on the sequence to see which lines are not yet learned.
        </p>
      ) : null}

      {simulation.status === "empty" ? (
        <p
          data-testid="sim-empty"
          className="rounded-md border border-line bg-surface p-3 text-sm text-fg-muted"
        >
          This version has no blocks to walk yet. Add a block to simulate its clicks.
        </p>
      ) : null}

      {simulation.status === "error" ? (
        <p
          role="alert"
          data-testid="sim-error"
          className="rounded-md border border-danger bg-surface p-3 text-sm text-danger"
        >
          This version could not be compiled to simulate: {simulation.message}
        </p>
      ) : null}

      {simulation.status === "ready" ? (
        <>
          <p data-testid="sim-step-count" className="text-xs text-fg-muted">
            One full cycle is <span className="font-semibold text-fg">{simulation.stepCount}</span>{" "}
            {simulation.stepCount === 1 ? "click" : "clicks"}, one compiled step per click.
          </p>

          <ol data-testid="sim-clicks" className="flex flex-col gap-1.5">
            {simulation.result.clicks.map((click) => {
              const dormant = new Set(click.dormant);
              const isBlank = click.attempted.length === 0;
              return (
                <li
                  key={click.click}
                  data-testid="sim-click"
                  data-click={click.click}
                  data-step={click.step}
                  className="rounded-md border border-line bg-surface px-3 py-2"
                >
                  <div className="flex items-baseline gap-2 text-xs text-fg-muted">
                    <span className="font-semibold text-fg">Click {click.click}</span>
                    <span>step {click.step}</span>
                  </div>
                  {isBlank ? (
                    <p data-testid="sim-blank-click" className="mt-1 text-sm text-fg-muted italic">
                      Blank click — a Pause fires no lines here; the pointer still advances.
                    </p>
                  ) : (
                    <ul className="mt-1 flex flex-col gap-1">
                      {click.attempted.map((line, lineIndex) => {
                        const lineDormant = dormant.has(line);
                        return (
                          <li
                            key={lineIndex}
                            data-testid="sim-line"
                            data-dormant={lineDormant}
                            className={
                              lineDormant
                                ? "flex flex-wrap items-center gap-2 rounded border border-warning/60 bg-warning/10 px-2 py-1 text-sm text-warning"
                                : "flex flex-wrap items-center gap-2 px-2 py-1 text-sm text-fg"
                            }
                          >
                            <code className="font-mono">{line}</code>
                            {lineDormant ? (
                              <span
                                data-testid="sim-dormant-badge"
                                className="rounded bg-warning/20 px-1.5 py-0.5 text-[0.65rem] font-semibold tracking-wide uppercase"
                              >
                                dormant · not learned at level {level}, skipped
                              </span>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>

          <section
            aria-label="What this dry run does not model"
            data-testid="sim-disclosure"
            className="rounded-md border border-line bg-surface p-3"
          >
            <h4 className="text-xs font-semibold tracking-wide text-fg-muted uppercase">
              What this dry run does not model
            </h4>
            <p className="mt-1 text-xs text-fg-muted">
              GSE compiles out of combat and cannot read the game&apos;s live state. This walk lists
              what the button attempts; it does not model:
            </p>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-xs text-fg-muted">
              {simulation.result.notModelled.map((line, index) => (
                <li key={index} data-testid="sim-not-modelled">
                  {line}
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : null}
    </section>
  );
}
