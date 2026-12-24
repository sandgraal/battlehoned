import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { EmptyArt } from "@/components/Art";
import { MatchCard, MatchesSignedOut, STILL_SAVING } from "@/components/matches/shared";
import { characterName } from "@/components/practice/Subhead";
import { SyncSteps } from "@/components/ui/SyncSteps";
import { notSent } from "@/lib/syncwords";
import { plural, resultLabel } from "@/lib/format";
import { getMatchBook } from "@/lib/matchbook";
import { visible } from "@/lib/safetext";
import type { MatchResult } from "@/lib/types";

import styles from "@/components/matches/matches.module.css";
import "../../character.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Battlegrounds" };

/** How many cards a page shows. */
const PER_PAGE = 25;

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Every synced battleground of one character. Signed in only, never public. */
export default async function MatchesPage({ params, searchParams }: Props) {
  const { id } = await params;
  const query = await searchParams;
  const book = await getMatchBook(id);
  if (book.kind === "not-found") notFound();
  if (book.kind === "signed-out") return <MatchesSignedOut title="Battlegrounds" />;
  const name = await characterName(id);

  const maps = [...new Set(book.matches.map((m) => m.map))].sort();
  const map = typeof query.map === "string" && maps.includes(query.map) ? query.map : null;
  const result: MatchResult | null = query.result === "win" || query.result === "loss" ? query.result : null;
  const shown = book.matches.filter((m) => (map === null || m.map === map) && (result === null || m.result === result));
  const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(query.page)) || 1));
  const listed = shown.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const saving = listed.find((m) => m.status === "provisional");

  const href = (m: string | null, r: MatchResult | null, p = 1): string => {
    const q = new URLSearchParams();
    if (m !== null) q.set("map", m);
    if (r !== null) q.set("result", r);
    if (p > 1) q.set("page", String(p));
    return `/c/${id}/matches${q.size ? `?${q.toString()}` : ""}`;
  };
  const filter = (label: string, to: string, on: boolean) => (
    <Link key={label} href={to} aria-current={on ? "true" : undefined}>
      {label}
    </Link>
  );

  return (
    <div data-testid="matches-page">
      <header className="page-head sub-head">
        <h1>
          Battlegrounds
          {name ? <span className="sub-name"> · {name}</span> : null}
        </h1>
        <p className="private-note" data-testid="private-note">
          <span aria-hidden="true">🔒</span> Only you see this page.
        </p>
      </header>

      {book.matches.length === 0 ? (
        <section className="panel" data-testid="no-matches">
          <EmptyArt name="matches" />
          <SyncSteps scope="matches" says={notSent("a battleground for this character", "matches")} />
        </section>
      ) : (
        <section className="panel" aria-label="All history">
          <nav className={styles.filters} aria-label="Result">
            {filter("All results", href(map, null), result === null)}
            {filter(resultLabel("win"), href(map, "win"), result === "win")}
            {filter(resultLabel("loss"), href(map, "loss"), result === "loss")}
          </nav>
          <nav className={styles.filters} aria-label="Battleground">
            {filter("Everywhere", href(null, result), map === null)}
            {maps.map((m) => filter(visible(m), href(m, result), m === map))}
          </nav>
          <p className="small muted" data-testid="match-count">
            {shown.length === book.matches.length
              ? plural(shown.length, "battleground")
              : `${shown.length} of ${plural(book.matches.length, "battleground")}`}
            .
          </p>
          <ul className="match-list" data-testid="history-list">
            {listed.map((m) => (
              <li key={m.match_id}>
                <MatchCard characterId={id} match={m} />
                {m === saving ? <p className={`small muted ${styles.saving}`}>Still being saved: {STILL_SAVING}</p> : null}
              </li>
            ))}
          </ul>
          {pages > 1 ? (
            <nav className={styles.pager} aria-label="Pages">
              {page > 1 ? <Link href={href(map, result, page - 1)}>← Newer</Link> : <span />}
              <span className="muted small">
                Page {page} of {pages}
              </span>
              {page < pages ? <Link href={href(map, result, page + 1)}>Older →</Link> : <span />}
            </nav>
          ) : null}
        </section>
      )}
      <nav className="char-jump" aria-label="Character">
        <Link href={`/c/${id}`}>← Character</Link>
        <Link href={`/c/${id}/opponents`}>Season and opponents</Link>
      </nav>
    </div>
  );
}
