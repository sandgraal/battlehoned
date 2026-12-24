import { Status } from "@/components/Art";
import { ItemIcon } from "@/components/character/ItemIcon";
import { dash, oneDecimal, sentence } from "@/lib/character";
import { levelNote, nextSteps, percentAfter, type Gate, type NextStep, type ReadinessItem, type ReadinessSlot, type ReadinessView } from "@/lib/readiness";

function gapLabel(gap: number): string {
  return `+${oneDecimal(gap).replace(/\.0$/, "")}`;
}

function OutLink({ href, children, testId }: { href: string; children: React.ReactNode; testId?: string }) {
  return (
    <a className="ready-link" href={href} target="_blank" rel="noopener noreferrer" data-testid={testId}>
      {children}
    </a>
  );
}

function Item({ item, empty }: { item: ReadinessItem | null; empty?: string }) {
  if (!item) {
    return (
      <span className="ready-item">
        <ItemIcon icon={null} size={34} empty />
        <span className="muted">{empty ?? "Empty"}</span>
      </span>
    );
  }
  return (
    <span className="ready-item">
      <ItemIcon icon={item.icon} quality={item.quality} size={34} label={item.name} />
      <span className="ready-item-text">
        <span className={`q-${item.quality}`}>{item.name}</span>
        <span className="small muted">
          {item.itemLevel !== null ? `Item level ${item.itemLevel}` : "Item level not known"}
          {item.score !== null ? ` · score ${oneDecimal(item.score)}` : " · not scored"}
        </span>
        {item.aboveCap ? (
          <span className="small muted" data-testid="above-cap">
            Needs a level above this list&apos;s, so it counts as nothing
          </span>
        ) : null}
      </span>
    </span>
  );
}

function GateLine({ gate }: { gate: Gate | null }) {
  if (!gate) return <span className="muted">—</span>;
  const parts: React.ReactNode[] = [];
  parts.push(gate.level !== null ? `Requires level ${gate.level}` : "No level required");
  for (const q of gate.quests) {
    parts.push(`Quest: ${q.name}${q.level !== null ? ` (level ${q.level})` : ""}`);
  }
  if (gate.bindsOnPickup) parts.push("Binds when picked up");
  return (
    <ul className="ready-gate">
      {parts.map((p, i) => (
        <li key={i}>{p}</li>
      ))}
    </ul>
  );
}

function Verdict({ s }: { s: ReadinessSlot }) {
  if (s.verdict === "upgrade" && s.gap !== null) return (
    <span className="gap-chip">
      <Status kind="warning" size={14} />
      {gapLabel(s.gap)}
    </span>
  );
  if (s.verdict === "best") return (
    <span className="best-chip">
      <Status kind="good" size={14} />
      At its best
    </span>
  );
  if (s.verdict === "none") return <span className="muted small">No item listed</span>;
  if (!s.worn || s.worn.score !== null) return <span className="muted small">Not compared</span>;
  return <span className="muted small">Not scored</span>;
}

function Row({ s, planner }: { s: ReadinessSlot; planner: string | null }) {
  const bestIsWorn = s.best !== null && s.worn !== null && s.best.itemId === s.worn.itemId;
  return (
    <li id={`ready-slot-${s.slot}`} className={`ready-row v-${s.verdict}`} data-testid={`ready-${s.slot}`}>
      <div className="ready-slot">
        <span className="ready-slot-name">{s.slotName}</span>
        <Verdict s={s} />
      </div>
      <div className="ready-pair">
        <div>
          <p className="ready-label">Worn</p>
          <Item item={s.worn} />
          {s.unscored ? <p className="small muted">Not scored: {s.unscored}</p> : null}
          {s.fromSuffix ? <p className="small muted">Scored from its suffix</p> : null}
        </div>
        <div>
          <p className="ready-label">Best for this level</p>
          {s.best ? (
            <Item item={s.best} />
          ) : (
            <Item item={null} empty="No item in the game tables fits this slot" />
          )}
        </div>
      </div>
      {s.best ? (
        <div className="ready-facts">
          <div>
            <p className="ready-label">Gate</p>
            <GateLine gate={s.gate} />
          </div>
          {s.from ? (
            <div>
              <p className="ready-label">Where it comes from</p>
              <p className="small" data-testid={`ready-from-${s.slot}`}>
                {s.from}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
      {s.words && s.verdict !== "best" ? <p className="small muted">{sentence(s.words)}</p> : null}
      <p className="ready-links small">
        {s.best?.wowheadUrl && !bestIsWorn ? (
          <OutLink href={s.best.wowheadUrl} testId={`ready-wowhead-best-${s.slot}`}>
            {s.best.name} on Wowhead
          </OutLink>
        ) : null}
        {s.worn?.wowheadUrl ? (
          <OutLink href={s.worn.wowheadUrl} testId={`ready-wowhead-worn-${s.slot}`}>
            {bestIsWorn ? `${s.worn.name} on Wowhead` : "Worn item on Wowhead"}
          </OutLink>
        ) : null}
        {planner ? (
          <OutLink href={planner} testId={`ready-planner-${s.slot}`}>
            Plan this slot on ForeverTwinking
          </OutLink>
        ) : null}
      </p>
    </li>
  );
}

export function ReadinessSummary({ view }: { view: ReadinessView }) {
  const pct = view.percent;
  const notScored = view.slots.filter((s) => s.verdict === "unknown" && s.worn !== null && s.worn.score === null).length;
  const notCompared = view.unknown - notScored;
  return (
    <div className="ready-summary" data-testid="ready-summary">
      <div
        className="ready-gauge"
        role="img"
        aria-label={pct !== null ? `${pct}% ready` : "Readiness not known"}
        style={{ ["--pct" as string]: String(pct ?? 0) }}
      >
        <span className="ready-pct" data-testid="ready-percent">
          {pct !== null ? `${pct}%` : "—"}
        </span>
      </div>
      <div className="ready-summary-text">
        <p className="ready-headline">
          {pct !== null ? (
            <>
              <strong>{pct}% ready</strong> against the best gear for level {dash(view.bracket)}.
            </>
          ) : (
            <>Readiness against the best gear for level {dash(view.bracket)} is not known: no slot could be scored.</>
          )}
        </p>
        <p className="small" data-testid="ready-counts">
          {view.atBest} of {view.scored} scored slots hold the best for this level
          {view.upgrades > 0 ? `; ${view.upgrades} can do better, worth ${gapLabel(view.totalGap)} score in all` : ""}.
          {notScored > 0 ? ` ${notScored} worn items are not scored, so they are left out.` : ""}
          {notCompared > 0 ? ` ${notCompared} ${notCompared === 1 ? "slot" : "slots"} cannot be compared, so ${notCompared === 1 ? "it is" : "they are"} left out.` : ""}
          {view.none > 0 ? ` ${view.none} slots have no item listed.` : ""}
        </p>
        <p className="small muted">
          {view.weights ? `Weights: ${view.weights}. ` : ""}
          {view.level !== null ? `The character is level ${view.level}. ` : ""}
          {levelNote(view.level, view.bracket) ? `${levelNote(view.level, view.bracket)} ` : ""}
          The percentage is the share of the best items&apos; score the worn items already hold, in the
          slots that can be compared.
        </p>
        {view.planner ? (
          <p>
            <OutLink href={view.planner} testId="ready-planner">
              Plan the gear for level {dash(view.bracket)} on ForeverTwinking
            </OutLink>
          </p>
        ) : view.plannerAbsent ? (
          <p className="small muted">No ForeverTwinking planner link: {view.plannerAbsent}.</p>
        ) : null}
      </div>
    </div>
  );
}

const FIRST_STEPS = 3;

function Step({ s }: { s: NextStep }) {
  return (
    <li data-testid="next-step">
      <a href={`#ready-slot-${s.slot}`}>{s.slotName}</a>: get <span className={`q-${s.item.quality}`}>{s.item.name}</span>{" "}
      <span className="gap-chip">{gapLabel(s.gain)}</span>
      <span className="small muted">
        {s.now ? "" : ` Needs level ${s.gate?.level ?? "?"}.`}
        {s.gate?.quests.length ? ` Quest: ${s.gate.quests.map((q) => q.name).join(", ")}.` : ""}
        {s.from ? ` From: ${s.from}.` : ""}
        {s.gate && !s.gate.bindsOnPickup ? " It does not bind when picked up, so another player can trade or sell it to you." : ""}
      </span>
    </li>
  );
}

/** The upgrades in the order worth doing them. */
export function NextSteps({ view }: { view: ReadinessView }) {
  const steps = nextSteps(view);
  if (!steps.length) return null;
  const first = steps.slice(0, FIRST_STEPS);
  const after = percentAfter(view, first);
  return (
    <div data-testid="next-steps-ready">
      <h3>Do next</h3>
      <ol className="ready-next">
        {first.map((s) => (
          <Step key={s.slot} s={s} />
        ))}
      </ol>
      {after !== null && view.percent !== null && after > view.percent ? (
        <p className="small" data-testid="ready-after">
          Those take you from {view.percent}% to {after}% ready.
        </p>
      ) : null}
      {steps.length > FIRST_STEPS ? (
        <details>
          <summary>{steps.length - FIRST_STEPS} more, in order</summary>
          <ol className="ready-next" start={FIRST_STEPS + 1}>
            {steps.slice(FIRST_STEPS).map((s) => (
              <Step key={s.slot} s={s} />
            ))}
          </ol>
        </details>
      ) : null}
      <p className="small muted">
        Ordered by what you can wear now, then by score gained. Score is not how hard an item is to get.
      </p>
    </div>
  );
}

export function ReadinessSlots({ view }: { view: ReadinessView }) {
  return (
    <>
      {view.sourcesAbsent ? (
        <p className="small muted" data-testid="ready-sources-absent">
          Where each item comes from is not known: {view.sourcesAbsent}.
        </p>
      ) : null}
      <ol className="ready-rows" data-testid="ready-rows">
        {view.slots.map((s) => (
          <Row key={s.slot} s={s} planner={view.planner} />
        ))}
      </ol>
      {view.notes.length ? (
        <details className="notes">
          <summary>How the scores are worked out</summary>
          <ul>
            {view.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}
