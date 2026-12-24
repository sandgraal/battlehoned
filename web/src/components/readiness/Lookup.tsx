import Link from "next/link";

import { ItemIcon } from "@/components/character/ItemIcon";
import { ReadinessBlock } from "@/components/readiness/Readiness";
import { LocalTime } from "@/components/ui/LocalTime";
import type { LookupView } from "@/lib/blizzard";
import { OTHER_SIDE_NOTE } from "@/lib/character";
import type { LookupReadiness } from "@/lib/lookupReadiness";

/** What the companion really adds that a missing public-profile field leaves out. */
const COMPANION_ADDS: Record<string, string> = {
  specialization: "specialization",
  "average item level": "item levels",
  "equipped item level": "item levels",
  "item level of each item": "per-item levels",
  equipment: "gear",
};

/** The one quiet line at the end: only what is missing and what the companion adds. */
export function missingNote(missing: string[], companion = false): string | null {
  let what = [...new Set(missing.flatMap((m) => COMPANION_ADDS[m] ?? []))];
  // With no average either, "item levels" says it; beside a shown average it would not be true.
  if (what.includes("item levels")) what = what.filter((w) => w !== "per-item levels");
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
 * Readiness for the looked-up gear (M26-22): the same block as a synced
 * character's readiness page, from the site's best-item table, or why there
 * is none.
 */
export function LookupReadinessView({
  readiness,
  bracketHref,
  ownCharacter = false,
}: {
  readiness: LookupReadiness;
  bracketHref: (bracket: number) => string;
  /** The player's own character: only then can the app score more of it. */
  ownCharacter?: boolean;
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
      <ReadinessBlock
        view={readiness.view}
        levels={<BracketLinks brackets={readiness.brackets} current={readiness.bracket} href={bracketHref} />}
        setup={ownCharacter}
        how={
          <p data-testid="lookup-readiness-source">
            The best items for this level are the battlehoned app&apos;s gear lists ({readiness.scopeWords}),
            worked out from the game tables of build {readiness.build}: {readiness.recorded}. They leave out what
            only a player&apos;s own game folder has: items the server sends as hotfixes, and where each item
            comes from. A worn item the table cannot score is listed as not scored. {OTHER_SIDE_NOTE}
          </p>
        }
      />
    </div>
  );
}

/** The level, race and class on one line under the name. */
const HEADLINE_FIELDS = ["level", "race", "class"];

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
  const headline = HEADLINE_FIELDS.flatMap((key) => {
    const v = view.fields.find((f) => f.key === key)?.value ?? null;
    return v === null ? [] : [key === "level" ? `Level ${v}` : v];
  }).join(" · ");
  const note = missingNote(view.missing, ownCharacter);
  const equipped =
    view.items === null || view.items.length === 0 ? (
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
    );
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
          {headline ? <p data-testid="lookup-headline">{headline}</p> : null}
          <p className="small muted" data-testid="lookup-fetched">
            From Blizzard, fetched <LocalTime iso={view.fetchedAt} />
          </p>
        </div>
      </div>

      <LookupReadinessView readiness={readiness} bracketHref={bracketHref} ownCharacter={ownCharacter} />

      <details className="lookup-more" data-testid="lookup-details">
        <summary>Character details</summary>
        <dl className="lookup-fields" data-testid="lookup-fields">
          {view.fields
            .filter((f) => f.value !== null)
            .map((f) => (
              <div key={f.key} style={{ display: "contents" }} data-testid={`field-${f.key}`}>
                <dt>{f.label}</dt>
                <dd>{f.key === "last_login" && f.value ? <LocalTime iso={f.value} /> : f.value}</dd>
              </div>
            ))}
        </dl>
        {note ? (
          <p className="small muted" data-testid="lookup-missing">
            {note}
          </p>
        ) : null}
      </details>
      {/* With nothing to compare, what is worn is the answer: shown open. */}
      <details className="lookup-more" data-testid="lookup-equipped" open={readiness.status === "missing"}>
        <summary>Everything equipped</summary>
        {equipped}
      </details>
      <p className="small muted">
        Character data from Blizzard Entertainment&apos;s API. <Link href="/privacy">Privacy</Link>
      </p>
    </section>
  );
}
