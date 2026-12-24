import Link from "next/link";

import { ItemIcon } from "@/components/character/ItemIcon";
import { ReadinessSlots, ReadinessSummary } from "@/components/readiness/Readiness";
import type { LookupView } from "@/lib/blizzard";
import { OTHER_SIDE_NOTE } from "@/lib/character";
import { formatDate } from "@/lib/format";
import type { LookupReadiness } from "@/lib/lookupReadiness";

/** What the companion really adds that a missing public-profile field leaves out. */
const COMPANION_ADDS: Record<string, string> = {
  specialization: "specialization",
  "average item level": "item levels",
  "equipped item level": "item levels",
  "item level of each item": "item levels",
  equipment: "gear",
};

/** The one quiet line at the end: only what is missing and what the companion adds. */
export function missingNote(missing: string[], companion = false): string | null {
  const what = [...new Set(missing.flatMap((m) => COMPANION_ADDS[m] ?? []))];
  if (what.length === 0) return null;
  const list = what.length === 1 ? (what[0] as string) : `${what.slice(0, -1).join(", ")} or ${what.at(-1)}`;
  return `Blizzard's public profile has no ${list} for this character${companion ? `; the companion adds ${what.length === 1 ? "it" : "them"}` : ""}.`;
}

/** The links to the other brackets the table has for this character. */
function BracketLinks({
  brackets,
  current,
  href,
}: {
  brackets: number[];
  current: number | null;
  href: (bracket: number) => string;
}) {
  const others = brackets.filter((b) => b !== current);
  if (others.length === 0) return null;
  return (
    <p className="small" data-testid="lookup-brackets">
      {current !== null ? "Other levels with a list: " : "Levels with a list: "}
      {others.map((b, i) => (
        <span key={b}>
          {i > 0 ? ", " : ""}
          <Link href={href(b)} data-testid={`lookup-bracket-${b}`}>
            level {b}
          </Link>
        </span>
      ))}
      .
    </p>
  );
}

/**
 * Bracket readiness for the looked-up gear (M26-22): the same summary and
 * slot rows as a synced character's readiness page, from the site's
 * best-item table, or why there is none.
 */
export function LookupReadinessView({
  readiness,
  bracketHref,
}: {
  readiness: LookupReadiness;
  bracketHref: (bracket: number) => string;
}) {
  if (readiness.status === "missing") {
    return (
      <div data-testid="lookup-readiness">
        <p data-testid="lookup-readiness-missing">{readiness.reason}</p>
        <BracketLinks brackets={readiness.brackets} current={null} href={bracketHref} />
      </div>
    );
  }
  return (
    <div data-testid="lookup-readiness">
      <ReadinessSummary view={readiness.view} />
      <BracketLinks brackets={readiness.brackets} current={readiness.bracket} href={bracketHref} />
      <p className="small muted" data-testid="lookup-readiness-source">
        The best items for this level are the battlehoned app&apos;s gear lists ({readiness.scopeWords}),
        worked out from the game tables of build {readiness.build}: {readiness.recorded}. They leave out what only a player&apos;s own game folder has: items
        the server sends as hotfixes, and where each item comes from. A worn item the table cannot
        score is listed as not scored. {OTHER_SIDE_NOTE}
      </p>
      <ReadinessSlots view={readiness.view} />
    </div>
  );
}

export function LookupResultView({
  view,
  readiness,
  bracketHref,
  heading = "h2",
  ownCharacter = false,
}: {
  /** The player's own listed character: the note says what the companion adds. */
  ownCharacter?: boolean;
  view: LookupView;
  /** Kept for callers: the page no longer says how long the site keeps an answer. */
  cached?: boolean;
  /** The name's heading level: the page's only `h1` where the page has no other. */
  heading?: "h1" | "h2";
  readiness: LookupReadiness;
  bracketHref: (bracket: number) => string;
}) {
  const Heading = heading;
  return (
    <section className="panel" data-testid="lookup-result" aria-labelledby="lookup-name">
      <div className="lookup-card">
        {view.portrait ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="lookup-portrait"
            src={view.portrait}
            alt=""
            width={84}
            height={84}
            referrerPolicy="no-referrer"
            data-testid="lookup-portrait"
          />
        ) : null}
        <div>
          <Heading id="lookup-name" data-testid="lookup-name">
            {view.name} <span className="muted small">{view.region.toUpperCase()}</span>
          </Heading>
          <p className="small muted" data-testid="lookup-fetched">
            From Blizzard, fetched <time dateTime={view.fetchedAt}>{formatDate(view.fetchedAt)}</time>
          </p>
          <dl className="lookup-fields" data-testid="lookup-fields">
            {view.fields
              .filter((f) => f.value !== null)
              .map((f) => (
              <div key={f.key} style={{ display: "contents" }} data-testid={`field-${f.key}`}>
                <dt>{f.label}</dt>
                <dd>{f.key === "last_login" && f.value ? formatDate(f.value) : f.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <h3>Equipped</h3>
      {view.items === null || view.items.length === 0 ? (
        <p className="muted">Blizzard lists nothing equipped.</p>
      ) : (
        <ul className="lookup-items" data-testid="lookup-items">
          {view.items.map((it, i) => (
            <li key={`${it.slot}-${i}`} data-testid={`lookup-item-${it.slot}`}>
              <span className="muted">{it.slotName}</span>
              <span>
                <span className="ready-item">
                  <ItemIcon icon={null} quality={it.quality} size={26} />
                  {it.wowhead ? (
                    <a className={`q-${it.quality}`} href={it.wowhead} target="_blank" rel="noopener noreferrer">
                      {it.name ?? "Unnamed item"}
                    </a>
                  ) : (
                    <span className={`q-${it.quality}`}>{it.name ?? "Unnamed item"}</span>
                  )}
                </span>
                {it.itemLevel !== null ? (
                  <span className="small" data-testid={`lookup-ilvl-${it.slot}`}>
                    {" "}
                    Item level: {it.itemLevel}
                  </span>
                ) : null}
                {it.enchantments.length ? <span className="small muted"> · {it.enchantments.join(", ")}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}

      {missingNote(view.missing, ownCharacter) ? (
        <p className="small muted" data-testid="lookup-missing">
          {missingNote(view.missing, ownCharacter)}
        </p>
      ) : null}

      <h3>Gear readiness</h3>
      <LookupReadinessView readiness={readiness} bracketHref={bracketHref} />
      <p className="small muted">
        Character data from Blizzard Entertainment&apos;s API. <Link href="/privacy">Privacy</Link>
      </p>
    </section>
  );
}
