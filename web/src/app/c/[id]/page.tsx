import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { EmptyArt, Icon } from "@/components/Art";
import { CharacterBanner, classStyle } from "@/components/character/Banner";
import { Fold } from "@/components/character/Fold";
import { GearBoard } from "@/components/character/Gear";
import { ModelFold } from "@/components/character/ModelFold";
import { Today } from "@/components/character/Panels";
import { NotSynced, ReportPanel, SyncedLine } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { ArtSlot, bannerArt, loadArt } from "@/components/character/slots/Art";
import { AssistantSlot } from "@/components/character/slots/Assistant";
import { BnetSlot } from "@/components/character/slots/Bnet";
import { Model3dSlot } from "@/components/character/slots/Model3d";
import { TodaySlot } from "@/components/character/slots/Today";
import { SpellAdvice } from "@/components/character/SpellAdvice";
import { Spells } from "@/components/character/Spells";
import {
  attempt,
  banner,
  paperdoll,
  siteButtons,
  spellsView,
  todayView,
  twinkView,
} from "@/lib/character";
import { gameKeys } from "@/lib/gamekeys";
import { currentSpells } from "@/lib/keybinds";
import { getCharacter, isDemo } from "@/lib/characters";
import { characterSpec } from "@/lib/keybinds";
import type { PageKind } from "@/lib/reports";
import { classBackdrop } from "@/lib/scenery";
import { SETTINGS_CHECK } from "@/lib/settingsCheck";
import { tableBrackets } from "@/lib/twinkbrackets";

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
  // The spell lists say what the keyboard says: a key the saved file has since changed is not counted.
  const savedSpells = reports["char spells"]?.body ?? null;
  const record = savedSpells ? await gameKeys(id) : null;
  const current = savedSpells
    ? attempt(() => currentSpells(savedSpells, reports["binds list"]?.body ?? null, record))
    : null;
  const spells = current?.ok ? current.value : savedSpells;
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
  const spellsOk = view("char spells", spells, () => (spells ? spellsView(spells) : null));
  const gearOk = !unreadable.has("char gear");
  // What the commands' --character takes: the reports' own "<Realm folder>/<Character>" (the CLI needs it
  // when two realms hold the same name, and the site cannot tell), else the gear report's folder name.
  const folder = characterSpec(gear, talents, twink, spells, simc, history) ?? (gearOk ? (b?.folder ?? null) : null);
  const synced = (k: PageKind): string | null => (unreadable.has(k) ? null : (reports[k]?.synced_at ?? null));
  const bad = (k: PageKind): boolean => unreadable.has(k);
  const demo = isDemo();
  const art = await loadArt();

  const coach = result.reports["binds coach"]?.body ?? null;
  return (
    <div className="char-page" style={classStyle(gearOk ? (b?.classToken ?? null) : null)} data-testid="character-page">
      <p className="private-note" data-testid="private-note">
        <span aria-hidden="true">🔒</span> Only you see this page.
        {demo ? " This preview shows a demo character." : null}
      </p>

      {gearOk && b && buttons ? (
        <CharacterBanner banner={b} buttons={buttons} synced={synced("char gear")} art={bannerArt(art, id)} />
      ) : (
        <ReportPanel id="banner" title="Character" kind="char gear" character={folder} synced={synced("char gear")} unreadable={bad("char gear")} />
      )}

      <nav className="char-jump" aria-label="This character's pages">
        <Link href={`/c/${id}/readiness`} data-testid="readiness-link">
          Gear readiness
        </Link>
        <Link href={`/c/${id}/keybinds`} data-testid="keybinds-link">
          Keybinds
        </Link>
        <Link href={`/c/${id}/state`} data-testid="state-link">
          {SETTINGS_CHECK}
        </Link>
        <Link href={`/c/${id}/talents`} data-testid="talents-link">
          Talents
        </Link>
        <Link href={`/c/${id}/simc`} data-testid="simc-link">
          SimulationCraft
        </Link>
        <Link href={`/c/${id}/timeline`} data-testid="timeline-link">
          Timeline
        </Link>
        <Link href={`/c/${id}/practice`} data-testid="practice-link">
          Practice
        </Link>
      </nav>

      <section id="gear" className="panel report-panel panel-gear" aria-labelledby="gear-title" data-testid="panel-char-gear">
        <header className="report-head">
          <h2 id="gear-title">
            <Icon name="gear" size={24} />
            Gear
          </h2>
        </header>
        {gearOk && synced("char gear") !== null ? (
          <SyncedLine synced={synced("char gear")} kind="char gear" />
        ) : (
          <>
            <EmptyArt name="gear" />
            <NotSynced kind="char gear" unreadable={bad("char gear")} character={folder} />
          </>
        )}
        <GearBoard
          doll={gearOk ? doll : null}
          banner={gearOk ? b : null}
          view={twinkV}
          others={(gearOk && gear ? view("char gear", gear, () => tableBrackets(gear)) : null) ?? {}}
          level={gearOk ? (b?.level ?? null) : null}
          character={folder}
          twinkStatus={
            twinkV && synced("char twink") !== null ? (
              <SyncedLine synced={synced("char twink")} kind="char twink" />
            ) : (
              <NotSynced kind="char twink" unreadable={bad("char twink")} character={folder} />
            )
          }
        />
        <ModelFold>
          <Model3dSlot art={classBackdrop(gearOk ? (b?.classToken ?? null) : null)} />
        </ModelFold>
      </section>

      <div className="char-more">
        <Fold id="more-today" title="Today: note, professions, bags" flag={today?.bags?.nearlyFull ? "Bags nearly full" : null}>
          <ReportPanel id="today" title="Today" kind="char gear" character={folder} synced={synced("char gear")} unreadable={bad("char gear")}>
            {today ? <Today view={today} /> : null}
          </ReportPanel>
          <TodaySlot characterId={id} />
        </Fold>
        <Fold id="more-spells" title="Spells" icon="spells" single>
          <ReportPanel id="spells" title="Spells" kind="char spells" character={folder} synced={synced("char spells")} unreadable={bad("char spells")}>
            {spells && spellsOk ? (
              <>
                <SpellAdvice report={spells} coach={coach} characterId={id} />
                <details data-testid="spellbook">
                  <summary>The whole spellbook</summary>
                  <Spells report={spells} />
                </details>
              </>
            ) : null}
          </ReportPanel>
        </Fold>
        <Fold id="more-bnet" title="Compare with Blizzard" single>
          <BnetSlot characterId={id} />
        </Fold>
        <Fold id="more-assistant" title="Ask an assistant" single>
          <AssistantSlot characterId={id} />
        </Fold>
        {/* The pictures panel is a disclosure of its own. */}
        <ArtSlot characterId={id} art={art} />
      </div>

      <details className="explain" data-testid="explain-character">
        <summary>How this works</summary>
        <p>
          Your gear is shown slot by slot. Plan gear upgrades compares it with the best gear for level 19, 29, 39,
          49 or 59.
        </p>
        <p>
          Everything here is what the game saved at the character&apos;s last logout or /reload, read by battlehoned on
          your computer and sent by the companion. A character Blizzard lists shows its gear with sign-in alone.
        </p>
        <p>Nothing on this page changes the game: notes and links are edited with battlehoned on your computer.</p>
        {demo ? <p>The demo character is a real one, read from a captured test install, not made up.</p> : null}
      </details>
    </div>
  );
}
