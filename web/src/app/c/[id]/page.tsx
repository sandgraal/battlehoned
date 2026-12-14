import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CharacterBanner, classStyle } from "@/components/character/Banner";
import { Paperdoll, TwinkGaps } from "@/components/character/Gear";
import { Simc, Timeline, Today } from "@/components/character/Panels";
import { ReportPanel } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { Spells } from "@/components/character/Spells";
import { Talents } from "@/components/character/Talents";
import {
  banner,
  paperdoll,
  siteButtons,
  talentsView,
  timelineView,
  todayView,
  twinkView,
} from "@/lib/character";
import { getCharacter } from "@/lib/characters";
import type { ReportKind } from "@/lib/reports";

import "../character.css";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const result = await getCharacter(id);
  if (result.kind !== "ok") return { title: "Character" };
  const gear = result.reports["char-gear"]?.body;
  return { title: gear ? banner(gear).name : "Character" };
}

export default async function CharacterPage({ params }: Props) {
  const { id } = await params;
  const result = await getCharacter(id);
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") return <SignedOut />;

  const { reports, unreadable } = result;
  const synced = (k: ReportKind): string | null => reports[k]?.synced_at ?? null;
  const bad = (k: ReportKind): boolean => unreadable.includes(k);
  const gear = reports["char-gear"]?.body ?? null;
  const twink = reports["char-twink"]?.body ?? null;
  const b = gear ? banner(gear) : null;

  return (
    <div className="char-page" style={classStyle(b?.classToken ?? null)} data-testid="character-page">
      <p className="private-note" data-testid="private-note">
        <span aria-hidden="true">🔒</span> Only you see this page. In this preview it shows a demo
        character: a real one, read by wowlab from its own captured test install, not made up.
      </p>

      {gear && b ? (
        <CharacterBanner banner={b} buttons={siteButtons(gear, twink)} synced={synced("char-gear")} />
      ) : (
        <ReportPanel id="banner" title="Character" kind="char-gear" synced={null} unreadable={bad("char-gear")} />
      )}

      <nav className="char-jump" aria-label="On this page">
        <a href="#gear">Gear</a>
        <a href="#twink">Twink gaps</a>
        <a href="#talents">Talents</a>
        <a href="#spells">Spells</a>
        <a href="#timeline">Timeline</a>
        <a href="#simc">SimulationCraft</a>
        <Link href={`/c/${id}/codex`} data-testid="codex-link">
          Codex
        </Link>
      </nav>

      <div className="char-grid">
        <ReportPanel id="gear" title="Gear" kind="char-gear" synced={synced("char-gear")} unreadable={bad("char-gear")} className="panel-gear">
          {gear && b ? <Paperdoll doll={paperdoll(gear, twink)} banner={b} /> : null}
        </ReportPanel>
        <ReportPanel id="today" title="Today" kind="char-gear" synced={synced("char-gear")} unreadable={bad("char-gear")} className="panel-today">
          {gear ? <Today view={todayView(gear)} /> : null}
        </ReportPanel>
      </div>

      <ReportPanel id="twink" title="Twink gaps" kind="char-twink" synced={synced("char-twink")} unreadable={bad("char-twink")}>
        {twink ? <TwinkGaps view={twinkView(twink)} /> : null}
      </ReportPanel>

      <ReportPanel id="talents" title="Talents" kind="talents-char" synced={synced("talents-char")} unreadable={bad("talents-char")}>
        {reports["talents-char"] ? <Talents view={talentsView(reports["talents-char"].body, gear)} /> : null}
      </ReportPanel>

      <ReportPanel id="spells" title="Spells" kind="char-spells" synced={synced("char-spells")} unreadable={bad("char-spells")}>
        {reports["char-spells"] ? <Spells report={reports["char-spells"].body} /> : null}
      </ReportPanel>

      <div className="char-grid char-grid-even">
        <ReportPanel id="timeline" title="Timeline" kind="char-history" synced={synced("char-history")} unreadable={bad("char-history")}>
          {reports["char-history"] ? <Timeline view={timelineView(reports["char-history"].body)} /> : null}
        </ReportPanel>
        <ReportPanel id="simc" title="SimulationCraft" kind="char-simc" synced={synced("char-simc")} unreadable={bad("char-simc")}>
          {reports["char-simc"] ? <Simc report={reports["char-simc"].body} /> : null}
        </ReportPanel>
      </div>

      <p className="muted small char-foot">
        Everything here is what the game saved at the character&apos;s last logout or /reload, read on
        your computer by wowlab and synced by the companion. Nothing on this page changes the game:
        notes and links are edited in the local tool.
      </p>
    </div>
  );
}
