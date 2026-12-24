import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { SignInButton } from "@/components/account/SignIn";
import { Enemies } from "@/components/matches/Enemies";
import { OpponentBook } from "@/components/opponents/OpponentBook";
import { Season } from "@/components/practice/Views";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { characterName } from "@/components/practice/Subhead";
import { PageBanner } from "@/components/Scenery";
import { attempt } from "@/lib/character";
import { getMatchBook } from "@/lib/matchbook";
import { getOpponentBook } from "@/lib/opponents";
import { planSetup } from "@/lib/player";
import { seasonView } from "@/lib/season";
import { UNREADABLE } from "@/lib/syncwords";

import "../../character.css";
import "../../../practice.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Season and opponents" };

/** The season, what to work on, and the record against each opponent. Signed in only, and never public. */
export default async function OpponentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await getOpponentBook(id);
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>Opponents</h1>
        <p>Your opponent book is private to you. Sign in to see it.</p>
        <SignInButton />
      </div>
    );
  }
  const name = await characterName(id);
  const matches = await getMatchBook(id);
  const season = matches.kind === "ok" ? attempt(() => seasonView(matches.matches)) : null;

  return (
    <div data-testid="opponents-page">
      <PageBanner name="rune-hall" />
      <header className="page-head sub-head">
        <p className="private-note" data-testid="private-note">
          <span aria-hidden="true">🔒</span> Only you see this page.
          {result.demo ? " In this preview its opponents are made up." : null}
        </p>
        <h1>
          Season and opponents
          {name ? <span className="sub-name"> · {name}</span> : null}
        </h1>
        <nav className="char-jump" aria-label="Character">
          <Link href={`/c/${id}`}>← Character</Link>
          <Link href={`/c/${id}/matches`}>All battlegrounds</Link>
        </nav>
      </header>
      {matches.kind === "ok" ? (
        <PlanSetupProvider setup={await planSetup()}>
          <section id="season" className="panel" aria-labelledby="season-title" data-testid="panel-season">
            <h2 id="season-title">Season</h2>
            {season?.ok ? <Season view={season.value} /> : <p className="muted">The synced matches could not be read. {UNREADABLE}</p>}
          </section>
          <Enemies id={id} matches={matches.matches} deaths={matches.deaths} />
        </PlanSetupProvider>
      ) : null}
      <OpponentBook {...result} />
    </div>
  );
}
