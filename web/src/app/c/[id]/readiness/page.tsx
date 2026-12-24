import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { classStyle } from "@/components/character/Banner";
import { ReportPanel, SyncedLine } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { ReadinessBlock } from "@/components/readiness/Readiness";
import { LocalTime } from "@/components/ui/LocalTime";
import { attempt, banner } from "@/lib/character";
import { characterSpec } from "@/lib/keybinds";
import { getCharacter } from "@/lib/characters";
import { readinessView } from "@/lib/readiness";
import { kindSlug } from "@/lib/reports";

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
      <header className="ready-head">
        <p className="small">
          <Link href={`/c/${id}`}>← Back to the character</Link>
        </p>
        <h1 data-testid="ready-title">
          Gear readiness{name ? <span className="muted">: {name.name}</span> : null}
        </h1>
      </header>

      {view && twink && !unreadable ? (
        <section id="readiness" className="panel report-panel" aria-label="Your gear against the best for its level" data-testid={`panel-${kindSlug("char twink")}`}>
          {view.keptAt ? (
            <p className="small muted" data-testid="ready-kept">
              This is gear from <LocalTime iso={view.keptAt} />: a later session ended before the gear was read again.
            </p>
          ) : null}
          <ReadinessBlock
            view={view}
            how={
              <>
                <p data-testid="ready-when">
                  {view.keptAt ? (
                    <>From gear the lab-addon kept from <LocalTime iso={view.keptAt} /></>
                  ) : view.savedAt ? (
                    <>From the game&apos;s save of <LocalTime iso={view.savedAt} /></>
                  ) : (
                    "From the last save"
                  )}
                  {view.tablesBuild ? `, scored with the game tables of ${view.tablesBuild}` : ""}.
                </p>
                <p>
                  Every score, gap and source here is the gear upgrades report battlehoned made on your computer
                  from the game&apos;s own item tables. Links open Wowhead and ForeverTwinking in a new tab; this
                  site sends them nothing. To look up a character without syncing, use <Link href="/search">Search</Link>.
                </p>
                <SyncedLine synced={twink.synced_at} kind="char twink" local />
              </>
            }
          />
        </section>
      ) : (
        <ReportPanel
          id="readiness"
          title="Your gear against the best for its level"
          kind="char twink"
          character={characterSpec(gear, twink?.body) ?? name?.folder ?? null}
          synced={null}
          unreadable={unreadable}
        />
      )}
    </div>
  );
}
