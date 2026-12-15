import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CharacterBanner, classStyle } from "@/components/character/Banner";
import { Paperdoll, TwinkGaps } from "@/components/character/Gear";
import { Simc, Timeline, Today } from "@/components/character/Panels";
import { ReportPanel } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { ArtSlot, bannerArt, loadArt } from "@/components/character/slots/Art";
import { AssistantSlot } from "@/components/character/slots/Assistant";
import { BnetSlot } from "@/components/character/slots/Bnet";
import { Model3dSlot } from "@/components/character/slots/Model3d";
import { SimsSlot } from "@/components/character/slots/Sims";
import { TodaySlot } from "@/components/character/slots/Today";
import { Spells } from "@/components/character/Spells";
import { Talents } from "@/components/character/Talents";
import {
  attempt,
  banner,
  paperdoll,
  simcView,
  siteButtons,
  spellsView,
  talentsView,
  timelineView,
  todayView,
  twinkView,
} from "@/lib/character";
import { getCharacter, isDemo } from "@/lib/characters";
import { characterSpec } from "@/lib/keybinds";
import type { PageKind } from "@/lib/reports";

import "../character.css";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const result = await getCharacter(id);
  if (result.kind !== "ok") return { title: "Character" };
  const gear = result.reports["char gear"]?.body;
  const b = gear ? attempt(() => banner(gear)) : null;
  return { title: b?.ok ? b.value.name : "Character" };
}

export default async function CharacterPage({ params }: Props) {
  const { id } = await params;
  const result = await getCharacter(id);
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") return <SignedOut />;

  const { reports } = result;
  const unreadable = new Set<PageKind>(result.unreadable);
  const gear = reports["char gear"]?.body ?? null;
  const twink = reports["char twink"]?.body ?? null;
  const talents = reports["talents char"]?.body ?? null;
  const spells = reports["char spells"]?.body ?? null;
  const simc = reports["char simc"]?.body ?? null;
  const history = reports["char history"]?.body ?? null;

  // Each view is mapped once; a body that passed the shape check but is
  // wrong deeper down marks its kind unreadable instead of failing the page.
  function view<T>(kind: PageKind, body: unknown, map: () => T): T | null {
    if (body === null) return null;
    const r = attempt(map);
    if (r.ok) return r.value;
    unreadable.add(kind);
    return null;
  }
  const twinkV = view("char twink", twink, () => (twink ? twinkView(twink) : null));
  const usable = twinkV ? twink : null;
  const b = view("char gear", gear, () => (gear ? banner(gear) : null));
  const doll = view("char gear", gear, () => (gear ? paperdoll(gear, usable) : null));
  const buttons = view("char gear", gear, () => (gear ? siteButtons(gear, usable) : null));
  const today = view("char gear", gear, () => (gear ? todayView(gear) : null));
  const talentsV = view("talents char", talents, () => (talents ? talentsView(talents, b ? gear : null) : null));
  const spellsOk = view("char spells", spells, () => (spells ? spellsView(spells) : null));
  const simcV = view("char simc", simc, () => (simc ? simcView(simc) : null));
  const timelineV = view("char history", history, () => (history ? timelineView(history) : null));

  const gearOk = !unreadable.has("char gear");
  // What the commands' --character takes: the reports' own "<Realm folder>/<Character>" (the CLI needs it
  // when two realms hold the same name, and the site cannot tell), else the gear report's folder name.
  const folder = characterSpec(gear, talents, twink, spells, simc, history) ?? (gearOk ? (b?.folder ?? null) : null);
  const synced = (k: PageKind): string | null => (unreadable.has(k) ? null : (reports[k]?.synced_at ?? null));
  const bad = (k: PageKind): boolean => unreadable.has(k);
  const demo = isDemo();
  const art = await loadArt();

  return (
    <div className="char-page" style={classStyle(gearOk ? (b?.classToken ?? null) : null)} data-testid="character-page">
      <p className="private-note" data-testid="private-note">
        <span aria-hidden="true">🔒</span> Only you see this page.
        {demo ? (
          <>
            {" "}
            In this preview it shows a demo character: a real one, read by wowlab from its own
            captured test install, not made up.
          </>
        ) : null}
      </p>

      {gearOk && b && buttons ? (
        <CharacterBanner banner={b} buttons={buttons} synced={synced("char gear")} art={bannerArt(art, id)} />
      ) : (
        <ReportPanel id="banner" title="Character" kind="char gear" character={folder} synced={synced("char gear")} unreadable={bad("char gear")} />
      )}

      <ArtSlot characterId={id} art={art} />

      <nav className="char-jump" aria-label="On this page">
        <a href="#gear">Gear</a>
        <a href="#twink">Twink gaps</a>
        <Link href={`/c/${id}/readiness`} data-testid="readiness-link">
          Bracket readiness
        </Link>
        <a href="#talents">Talents</a>
        <a href="#spells">Spells</a>
        <a href="#timeline">Timeline</a>
        <a href="#simc">SimulationCraft</a>
        <Link href={`/c/${id}/keybinds`} data-testid="keybinds-link">
          Keybinds
        </Link>
        <Link href={`/c/${id}/codex`} data-testid="codex-link">
          Codex
        </Link>
        <Link href={`/c/${id}/practice`} data-testid="practice-link">
          Practice
        </Link>
        <Link href={`/c/${id}/state`} data-testid="state-link">
          Desired state
        </Link>
      </nav>

      <div className="char-grid">
        <ReportPanel id="gear" title="Gear" kind="char gear" character={folder} synced={synced("char gear")} unreadable={bad("char gear")} className="panel-gear">
          {doll && b ? <Paperdoll doll={doll} banner={b} /> : null}
        </ReportPanel>
        <ReportPanel id="today" title="Today" kind="char gear" character={folder} synced={synced("char gear")} unreadable={bad("char gear")} className="panel-today">
          {today ? <Today view={today} /> : null}
        </ReportPanel>
      </div>

      <TodaySlot characterId={id} />
      <BnetSlot characterId={id} />
      <Model3dSlot characterId={id} />

      <ReportPanel id="twink" title="Twink gaps" kind="char twink" character={folder} synced={synced("char twink")} unreadable={bad("char twink")}>
        {twinkV ? <TwinkGaps view={twinkV} /> : null}
      </ReportPanel>

      <ReportPanel id="talents" title="Talents" kind="talents char" character={folder} synced={synced("talents char")} unreadable={bad("talents char")}>
        {talentsV ? <Talents view={talentsV} /> : null}
      </ReportPanel>

      <ReportPanel id="spells" title="Spells" kind="char spells" character={folder} synced={synced("char spells")} unreadable={bad("char spells")}>
        {spells && spellsOk ? <Spells report={spells} /> : null}
      </ReportPanel>

      <div className="char-grid char-grid-even">
        <ReportPanel id="timeline" title="Timeline" kind="char history" character={folder} synced={synced("char history")} unreadable={bad("char history")}>
          {timelineV ? <Timeline view={timelineV} /> : null}
        </ReportPanel>
        <ReportPanel id="simc" title="SimulationCraft" kind="char simc" character={folder} synced={synced("char simc")} unreadable={bad("char simc")}>
          {simcV ? <Simc view={simcV} /> : null}
        </ReportPanel>
      </div>

      <SimsSlot characterId={id} />
      <AssistantSlot characterId={id} />

      <p className="muted small char-foot">
        Everything here is what the game saved at the character&apos;s last logout or /reload, read on
        your computer by wowlab and synced by the companion. Nothing on this page changes the game:
        notes and links are edited in the local tool.
      </p>
    </div>
  );
}
