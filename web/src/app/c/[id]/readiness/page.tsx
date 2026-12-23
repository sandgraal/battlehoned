import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageBanner } from "@/components/Scenery";
import { classStyle } from "@/components/character/Banner";
import { ReportPanel } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { NextSteps, ReadinessSlots, ReadinessSummary } from "@/components/readiness/Readiness";
import { attempt, banner } from "@/lib/character";
import { characterSpec } from "@/lib/keybinds";
import { getCharacter } from "@/lib/characters";
import { formatDate } from "@/lib/format";
import { readinessView } from "@/lib/readiness";

import "../../character.css";
import "../../../readiness.css";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const result = await getCharacter(id);
  const gear = result.kind === "ok" ? result.reports["char gear"]?.body : undefined;
  const b = gear ? attempt(() => banner(gear)) : null;
  return { title: b?.ok ? `Gear readiness: ${b.value.name}` : "Gear readiness" };
}

/** Bracket readiness (M26-10): `char twink` on the web, from the synced report. */
export default async function ReadinessPage({ params }: Props) {
  const { id } = await params;
  const result = await getCharacter(id);
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") return <SignedOut />;
  const { reports } = result;
  const gear = reports["char gear"]?.body ?? null;
  const twink = reports["char twink"] ?? null;
  const b = gear ? attempt(() => banner(gear)) : null;
  const name = b?.ok ? b.value : null;
  const mapped = twink ? attempt(() => readinessView(twink.body)) : null;
  const view = mapped?.ok ? mapped.value : null;
  const unreadable = result.unreadable.includes("char twink") || (twink !== null && view === null);

  return (
    <div className="char-page ready-page" style={classStyle(name?.classToken ?? null)} data-testid="readiness-page">
      <p className="private-note" data-testid="private-note">
        <span aria-hidden="true">🔒</span> Only you see this page.
      </p>
      <PageBanner name="banner-readiness" />
      <header className="ready-head">
        <p className="small">
          <Link href={`/c/${id}`}>← Back to the character</Link>
        </p>
        <h1 data-testid="ready-title">
          Gear readiness{name ? <span className="muted">: {name.name}</span> : null}
        </h1>
        <p className="muted page-says" data-testid="page-says">
          How ready this character&apos;s gear is, against the site&apos;s lists of the best gear for levels 19, 29, 39, 49 and 59; it needs the app on
          your computer to send the gear (a character Blizzard lists shows it with sign-in alone).
        </p>
        {view ? (
          <p className="small muted" data-testid="ready-when">
            {view.words ? `${view.words}. ` : ""}
            {view.keptAt
              ? `From gear the lab-addon kept from ${formatDate(view.keptAt)} (a later session ended before it read the gear again)`
              : view.savedAt
                ? `From the game's save of ${formatDate(view.savedAt)}`
                : "From the last save"}
            {view.tablesBuild ? `, scored with the game tables of ${view.tablesBuild}` : ""}.
          </p>
        ) : null}
      </header>

      <ReportPanel
        id="readiness"
        title="Your gear against the best for its level"
        kind="char twink"
        character={characterSpec(gear, twink?.body) ?? name?.folder ?? null}
        synced={twink && !unreadable ? twink.synced_at : null}
        unreadable={unreadable}
      >
        {view ? (
          <>
            <ReadinessSummary view={view} />
            <NextSteps view={view} />
            <ReadinessSlots view={view} />
          </>
        ) : null}
      </ReportPanel>

      <p className="muted small char-foot">
        Every score, gap and source here is the gear upgrades report battlehoned made on your computer from the
        game&apos;s own item tables. Links open Wowhead and ForeverTwinking in a new tab; this site
        sends them nothing. To look up a character without syncing, use{" "}
        <Link href="/search">Search</Link>.
      </p>
    </div>
  );
}
