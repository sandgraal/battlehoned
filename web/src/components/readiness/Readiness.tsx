import Link from "next/link";
import type { ReactNode } from "react";

import { Status } from "@/components/Art";
import { ItemIcon } from "@/components/character/ItemIcon";
import { HisLine } from "@/components/HisLine";
import { nothingBetter } from "@/lib/sandgraal";
import { AUCTION_WORDS, EFFECTS_TOO, dash, oneDecimal, sentence } from "@/lib/character";
import { levelNote, nextSteps, percentAfter, shownSlot, type Gate, type NextStep, type ReadinessItem, type ReadinessSlot, type ReadinessView } from "@/lib/readiness";

function gapLabel(gap: number): string {
  return `+${oneDecimal(gap).replace(/\.0$/, "")}`;
}

/** A weight set's name as words: "feral_tank" reads "Feral tank". */
function setName(name: string): string {
  const words = name.replace(/_+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The report's sentences say "bracket"; a player reads "level group". */
function levelGroups(text: string): string {
  return text.replace(/\bbracket(s?)\b/g, "level group$1");
}

/** A link out of this site: `site` is named in its title and to a screen reader. */
function OutLink({
  href,
  site,
  label,
  children,
  testId,
  className = "ready-link",
}: {
  href: string;
  site: "Wowhead" | "ForeverTwinking";
  /** What the link is called, for the title. */
  label: string;
  children: ReactNode;
  testId?: string;
  className?: string;
}) {
  return (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer" title={`${site}: ${label}, in a new tab`} data-testid={testId}>
      {children}
      <span className="ready-sr"> on {site}</span>
    </a>
  );
}

/** One item on one line: its name (the Wowhead link), then its figures. */
function Item({ item, label, testId, fromSuffix = false }: { item: ReadinessItem | null; label: string; testId?: string; fromSuffix?: boolean }) {
  return (
    <p className="ready-line">
      <span className="ready-label">{label}</span>
      <ItemIcon icon={item?.icon ?? null} quality={item?.quality} size={22} label={item?.name} empty={!item} />
      {!item ? (
        <span className="muted">Empty</span>
      ) : (
        <span className="ready-item-text">
          <span>
            {item.wowheadUrl ? (
              <OutLink href={item.wowheadUrl} site="Wowhead" label={item.name} testId={testId} className={`ready-name q-${item.quality}`}>
                {item.name}
              </OutLink>
            ) : (
              <span className={`q-${item.quality}`}>{item.name}</span>
            )}{" "}
            <span className="small muted">
              {item.itemLevel !== null ? `item level ${item.itemLevel} · ` : ""}
              {item.score !== null ? `score ${oneDecimal(item.score)}` : "not scored"}
            </span>
          </span>
          {fromSuffix ? <span className="small muted">Scored from its suffix</span> : null}
          {item.aboveCap ? (
            <span className="small muted" data-testid="above-cap">
              Needs a level above this list&apos;s, so it counts as nothing
            </span>
          ) : null}
        </span>
      )}
    </p>
  );
}

function requires(gate: Gate): string[] {
  return [
    gate.level !== null ? `Requires level ${gate.level}` : "No level required",
    ...gate.quests.map((q) => `Quest: ${q.name}${q.level !== null ? ` (level ${q.level})` : ""}`),
    ...(gate.bindsOnPickup ? ["Binds when picked up"] : []),
  ];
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
  return null;
}

/** The part of a slot's sentence that changes how to read its figure. */
function slotCaveat(s: ReadinessSlot): string | null {
  if (!s.words) return null;
  if (s.words.includes("main hand and off hand together")) return sentence(s.words);
  return s.verdict === "upgrade" && s.words.endsWith(EFFECTS_TOO) ? "Effects are not counted." : null;
}

function Row({ view, s: own }: { view: ReadinessView; s: ReadinessSlot }) {
  const { slot: s, note } = shownSlot(view, own);
  const planner = view.planner;
  // The same item with another random suffix is another item to get.
  const bestIsWorn = s.best !== null && s.worn !== null && s.best.itemId === s.worn.itemId && s.best.suffixId === s.worn.suffixId;
  const other = s.best !== null && !bestIsWorn;
  const caveat = note ?? slotCaveat(s);
  return (
    <li id={`ready-slot-${s.slot}`} className={`ready-row v-${s.verdict}`} data-testid={`ready-${s.slot}`}>
      <div className="ready-slot">
        <span className="ready-slot-name">{s.slotName}</span>
        <Verdict s={s} />
      </div>
      <Item item={s.worn} label="Worn" testId={`ready-wowhead-worn-${s.slot}`} fromSuffix={s.fromSuffix} />
      {other ? <Item item={s.best} label="Best" testId={`ready-wowhead-best-${s.slot}`} /> : null}
      {(other && (s.gate || s.from)) || planner ? (
        <ul className="ready-meta small muted">
          {other && s.gate ? requires(s.gate).map((r) => <li key={r}>{r}</li>) : null}
          {other && s.from ? <li data-testid={`ready-from-${s.slot}`}>{s.from}</li> : null}
          {planner ? (
            <li>
              <OutLink href={planner} site="ForeverTwinking" label="Planner (outside site)" testId={`ready-planner-${s.slot}`}>
                Planner (outside site)
              </OutLink>
            </li>
          ) : null}
        </ul>
      ) : null}
      {caveat ? <p className="small muted ready-caveat">{caveat}</p> : null}
    </li>
  );
}

function counts(view: ReadinessView): string {
  const notScored = view.slots.filter((s) => s.verdict === "unknown" && s.worn !== null && s.worn.score === null).length;
  const notCompared = view.unknown - notScored;
  return (
    `${view.atBest} of ${view.scored} scored slots hold the best for this level` +
    `${view.upgrades > 0 ? `; ${view.upgrades} can do better, worth ${gapLabel(view.totalGap)} score in all` : ""}.` +
    (notScored > 0 ? ` ${notScored} worn items are not scored, so they are left out.` : "") +
    (notCompared > 0 ? ` ${notCompared} ${notCompared === 1 ? "slot" : "slots"} cannot be compared, so ${notCompared === 1 ? "it is" : "they are"} left out.` : "") +
    (view.none > 0 ? ` ${view.none} slots have no item listed.` : "")
  );
}

/** How many slots the percentage counts, and what it leaves out, in one line. */
function compared(view: ReadinessView): string {
  const empty = view.slots.filter((s) => (s.verdict === "upgrade" || s.verdict === "best") && s.worn === null).length;
  const notScored = view.slots.filter((s) => s.verdict === "unknown" && s.worn !== null && s.worn.score === null).length;
  const rest = view.slots.length - view.scored - notScored;
  return [
    `Compared on ${view.scored} of ${view.slots.length} slots`,
    empty > 0 ? `${empty} ${empty === 1 ? "is" : "are"} empty` : null,
    notScored > 0 ? `${notScored} worn ${notScored === 1 ? "item" : "items"} could not be scored` : null,
    rest > 0 ? `${rest} ${notScored > 0 ? "more " : ""}cannot be compared` : null,
  ]
    .filter((part) => part !== null)
    .join("; ")
    .concat(".");
}

/** The percentage, what it means and counts, and the planner for that level. */
export function ReadinessSummary({ view, planner = true }: { view: ReadinessView; planner?: boolean }) {
  const pct = view.percent;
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
              <strong>{pct}% ready</strong> for level {dash(view.bracket)}
            </>
          ) : (
            <>Readiness for level {dash(view.bracket)} is not known: no slot could be scored.</>
          )}
        </p>
        <p className="small" data-testid="ready-compared">
          {compared(view)}
        </p>
        {planner && view.planner ? (
          <p className="small">
            <OutLink href={view.planner} site="ForeverTwinking" label={`Level ${dash(view.bracket)} planner (outside site)`} testId="ready-planner">
              Level {dash(view.bracket)} planner (outside site)
            </OutLink>
          </p>
        ) : null}
      </div>
    </div>
  );
}

const FIRST_STEPS = 3;

function Step({ s, base }: { s: NextStep; base: string }) {
  return (
    <li data-testid="next-step">
      <a href={`${base}#ready-slot-${s.slot}`}>{s.slotName}</a>
      {s.also ? (
        <>
          {" "}
          and <a href={`${base}#ready-slot-${s.also.slot}`}>{s.also.slotName}</a>
        </>
      ) : null}
      : get {s.also ? "two of " : s.another ? "another " : ""}
      <span className={`q-${s.item.quality}`}>{s.item.name}</span>
      {(s.also || s.another) && (s.item.unique === undefined || (s.item.binds && !s.known))
        ? ", if the game lets you wear two"
        : ""}{" "}
      <span className="gap-chip">{gapLabel(s.gain)}</span>
      <span className="small muted">
        {s.now ? "" : ` Needs level ${s.gate?.level ?? "?"}.`}
        {s.gate?.quests.length ? ` Quest: ${s.gate.quests.map((q) => q.name).join(", ")}.` : ""}
        {s.from ? (s.known ? ` From: ${s.from}.` : ` ${s.from}.`) : ""}
        {s.gate && !s.gate.bindsOnPickup && s.from !== AUCTION_WORDS ? " Can be traded or sold to you." : ""}
      </span>
    </li>
  );
}

/**
 * The upgrades in the order worth doing them. A page without the slot list
 * gives `base`, the page that has it, and leaves out the rest with `more`.
 */
export function NextSteps({ view, base = "", more = true }: { view: ReadinessView; base?: string; more?: boolean }) {
  const steps = nextSteps(view);
  if (!steps.length) return null;
  const first = steps.slice(0, FIRST_STEPS);
  const after = percentAfter(view, first);
  return (
    <div data-testid="next-steps-ready">
      <h2 className="ready-h">Do next</h2>
      <ol className="ready-next">
        {first.map((s) => (
          <Step key={s.slot} s={s} base={base} />
        ))}
      </ol>
      {after !== null && view.percent !== null && after > view.percent ? (
        <p className="small" data-testid="ready-after">
          Those take you from {view.percent}% to {after}% ready.
        </p>
      ) : null}
      {more && steps.length > FIRST_STEPS ? (
        <details>
          <summary>{steps.length - FIRST_STEPS} more, in order</summary>
          <ol className="ready-next" start={FIRST_STEPS + 1}>
            {steps.slice(FIRST_STEPS).map((s) => (
              <Step key={s.slot} s={s} base={base} />
            ))}
          </ol>
        </details>
      ) : null}
    </div>
  );
}

/** Why a slot is not compared, said once over its group. */
function uncomparedReason(s: ReadinessSlot): string {
  if (s.unscored) return `Not scored: ${s.unscored}`;
  return s.words ? sentence(s.words) : "Not compared";
}

/** Upgrades in "Do next" order, then the slots at their best, then those not compared, one group per reason. */
export function ReadinessSlots({ view }: { view: ReadinessView }) {
  const order = nextSteps(view).flatMap((s) => (s.also ? [s.slot, s.also.slot] : [s.slot]));
  const rank = (s: ReadinessSlot) => {
    const i = order.indexOf(s.slot);
    return i < 0 ? order.length : i;
  };
  const compared = [
    ...view.slots.filter((s) => s.verdict === "upgrade").sort((a, b) => rank(a) - rank(b) || (b.gap ?? 0) - (a.gap ?? 0)),
    ...view.slots.filter((s) => s.verdict === "best"),
  ];
  const groups = new Map<string, ReadinessSlot[]>();
  for (const s of view.slots) {
    if (s.verdict === "upgrade" || s.verdict === "best") continue;
    const why = uncomparedReason(s);
    groups.set(why, [...(groups.get(why) ?? []), s]);
  }
  return (
    <div data-testid="ready-rows">
      <ol className="ready-rows">
        {compared.map((s) => (
          <Row key={s.slot} view={view} s={s} />
        ))}
      </ol>
      {groups.size > 0 ? (
        <>
          <h2 className="ready-h">Not compared</h2>
          {[...groups].map(([why, slots]) => (
            <div key={why} data-testid="ready-group">
              <p className="ready-why">{why}</p>
              <ol className="ready-rows">
                {slots.map((s) => (
                  <Row key={s.slot} view={view} s={s} />
                ))}
              </ol>
            </div>
          ))}
        </>
      ) : null}
    </div>
  );
}

/** Method, limits and standing caveats, closed until asked for. */
function HowReadiness({ view, children }: { view: ReadinessView; children?: ReactNode }) {
  const note = levelNote(view.level, view.bracket);
  return (
    <details className="explain" data-testid="ready-how">
      <summary>How this works</summary>
      <p data-testid="ready-counts">{counts(view)}</p>
      <p>
        The percentage is the share of the best items&apos; score the worn items already hold, in the slots that
        can be compared. &quot;Do next&quot; puts a weapon you can wear now first when your main hand is empty, then what you can
        wear now; among those, what you can go and get (a place is known, or it can be traded), then by score
        gained. Score is not how hard an item is to get.
      </p>
      <p>
        {view.weights ? `Scored for ${setName(view.weights)}. ` : ""}
        {view.level !== null ? `The character is level ${view.level}. ` : ""}
        {note ?? ""}
      </p>
      {!view.planner && view.plannerAbsent ? <p>No ForeverTwinking planner link: {levelGroups(view.plannerAbsent)}.</p> : null}
      {view.sourcesAbsent ? (
        <p data-testid="ready-sources-absent">
          {/questie/i.test(view.sourcesAbsent)
            ? "Where each item comes from is not shown here. With the Questie addon installed, the app on your computer can say."
            : `Where each item comes from is not known: ${view.sourcesAbsent}.`}
        </p>
      ) : null}
      {view.notes.length ? (
        <ul>
          {view.notes.map((n) => (
            <li key={n}>{levelGroups(n)}</li>
          ))}
        </ul>
      ) : null}
      {children}
    </details>
  );
}

/**
 * The readiness block of every page that has one: the percentage and "Do
 * next" first, the slots next, the method closed. `levels` is the level
 * picker; `setup` offers the app where worn items go unscored without it;
 * `how` adds what only this page knows to "How this works".
 */
export function ReadinessBlock({
  view,
  levels,
  setup = false,
  how,
}: {
  view: ReadinessView;
  levels?: ReactNode;
  setup?: boolean;
  how?: ReactNode;
}) {
  const unscored = view.slots.filter((s) => s.unscored !== null).length;
  return (
    <>
      <ReadinessSummary view={view} />
      {nothingBetter(view) ? <HisLine line="nothingBetter" /> : null}
      <NextSteps view={view} />
      {levels}
      {setup && unscored > 0 ? (
        <div className="ready-setup" data-testid="ready-setup">
          <p className="small">
            {unscored === 1 ? "1 worn item cannot" : `${unscored} worn items cannot`} be scored from Blizzard&apos;s data alone.
          </p>
          <Link className="button" href="/me#setup" data-testid="setup-button">
            Set up the app to score more slots
          </Link>
          <p className="small muted">It also adds this character&apos;s gear history, talents, matches and backups.</p>
        </div>
      ) : null}
      <ReadinessSlots view={view} />
      <HowReadiness view={view}>{how}</HowReadiness>
    </>
  );
}
