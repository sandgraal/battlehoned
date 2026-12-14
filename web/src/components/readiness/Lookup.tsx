import Link from "next/link";

import { ItemIcon } from "@/components/character/ItemIcon";
import { ReadinessSlots, ReadinessSummary } from "@/components/readiness/Readiness";
import { REGIONS, type LookupView } from "@/lib/blizzard";
import { formatDate } from "@/lib/format";
import type { LookupReadiness } from "@/lib/lookupReadiness";

/** "Not returned by Blizzard": a field the API did not give, shown as missing, never guessed. */
export function Missing() {
  return (
    <span className="missing" data-testid="missing">
      Not returned by Blizzard
    </span>
  );
}

export function LookupForm({ region, name, realm }: { region?: string; name?: string; realm?: string }) {
  return (
    <form className="lookup-form" action="/lookup" method="get" data-testid="lookup-form">
      <label>
        Region
        <select name="region" defaultValue={region ?? "us"}>
          {REGIONS.map((r) => (
            <option key={r} value={r}>
              {r.toUpperCase()}
            </option>
          ))}
        </select>
      </label>
      <label>
        First name
        <input name="name" defaultValue={name ?? ""} maxLength={24} required autoComplete="off" spellCheck={false} />
      </label>
      <label>
        Second name
        <input name="realm" defaultValue={realm ?? ""} maxLength={24} required autoComplete="off" spellCheck={false} />
      </label>
      <button type="submit">Look up</button>
    </form>
  );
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
      {current !== null ? "Other brackets: " : "Brackets with lists: "}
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
        The bracket&apos;s best items are the wowlab app&apos;s twink lists ({readiness.scopeWords}),
        worked out from the game tables of build {readiness.build}: {readiness.recorded}. They leave out what only a player&apos;s own game folder has: items
        the server sends as hotfixes, and where each item comes from. A worn item the table cannot
        score is listed as not scored.
      </p>
      <ReadinessSlots view={readiness.view} />
    </div>
  );
}

export function LookupResultView({
  view,
  cached,
  readiness,
  bracketHref,
}: {
  view: LookupView;
  cached: boolean;
  readiness: LookupReadiness;
  bracketHref: (bracket: number) => string;
}) {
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
          <h2 id="lookup-name" data-testid="lookup-name">
            {view.name} <span className="muted small">{view.region.toUpperCase()}</span>
          </h2>
          <p className="small muted" data-testid="lookup-fetched">
            Fetched from Blizzard <time dateTime={view.fetchedAt}>{formatDate(view.fetchedAt)}</time>
            {cached ? " (this site keeps an answer for a day, never more than 30)" : ""}.
          </p>
          <dl className="lookup-fields" data-testid="lookup-fields">
            {view.fields.map((f) => (
              <div key={f.key} style={{ display: "contents" }} data-testid={`field-${f.key}`}>
                <dt>{f.label}</dt>
                <dd>{f.value === null ? <Missing /> : f.key === "last_login" ? formatDate(f.value) : f.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <h3>Equipped</h3>
      {view.items === null ? (
        <p>
          <Missing />
        </p>
      ) : view.items.length === 0 ? (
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
                <span className="small" data-testid={`lookup-ilvl-${it.slot}`}>
                  {" "}
                  Item level: {it.itemLevel !== null ? it.itemLevel : <Missing />}
                </span>
                {it.enchantments.length ? <span className="small muted"> · {it.enchantments.join(", ")}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}

      {view.missing.length ? (
        <p className="small muted" data-testid="lookup-missing">
          Blizzard did not return: {view.missing.join(", ")}. Nothing here is filled in from anywhere
          else.
        </p>
      ) : null}

      <h3>Bracket readiness</h3>
      <LookupReadinessView readiness={readiness} bracketHref={bracketHref} />
      <p className="small muted">
        Character data from Blizzard Entertainment&apos;s API. <Link href="/privacy">Privacy</Link>
      </p>
    </section>
  );
}
