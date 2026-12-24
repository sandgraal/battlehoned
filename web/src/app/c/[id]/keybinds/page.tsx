import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { classStyle } from "@/components/character/Banner";
import { SignedOut } from "@/components/character/SignedOut";
import { SentHow } from "@/components/ui/SentHow";
import { CopyFromSlot } from "@/components/keybinds/slots/CopyFrom";
import { Answers } from "@/components/keybinds/Answers";
import { Workbench } from "@/components/keybinds/Workbench";
import { attempt, banner } from "@/lib/character";
import { getCharacter, getKeySources, isDemo } from "@/lib/characters";
import { planSetup } from "@/lib/player";
import { assistantText, fixFirst, keyLabels, learnedSpells, macroAdvice, macroIdeas, oldRanks, suggestionsOf, type MacroAdvice } from "@/lib/advice";
import { answers } from "@/lib/keyspells";
import { bindingNotes, characterFolder, characterSpec, coachView, keyRows, macroCheckView, macroViews, currentSpells, keysSentSince, PET_CLASSES, spellKeys, unusedView } from "@/lib/keybinds";
import { recentPlans } from "@/lib/planstate-server";
import { gameKeys } from "@/lib/gamekeys";
import type { PageKind } from "@/lib/reports";
import { visible } from "@/lib/safetext";

import "../../character.css";
import "../../keybinds.css";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const result = await getCharacter(id);
  const gear = result.kind === "ok" ? result.reports["char gear"]?.body : undefined;
  const b = gear ? attempt(() => banner(gear)) : null;
  return { title: b?.ok ? `Keybinds: ${b.value.name}` : "Keybinds" };
}

/**
 * The character's keys and macros (M26-13), the web counterpart of the local
 * Keybinds view: the keyboard map by modifier layer, the coach's findings,
 * the macros, their check and the ones on no action bar. Edits become a
 * proposal file the player downloads and applies with battlehoned; the site never
 * writes to the player's machine (ADR-0050 decision 9).
 */
export default async function KeybindsPage({ params }: Props) {
  const { id } = await params;
  const result = await getCharacter(id);
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") return <SignedOut />;

  const { reports } = result;
  const unreadable = new Set<PageKind>(result.unreadable);
  function view<T>(kind: PageKind, map: () => T | null): T | null {
    const r = attempt(map);
    if (r.ok) return r.value;
    unreadable.add(kind);
    return null;
  }
  const binds = reports["binds list"]?.body ?? null;
  const coach = reports["binds coach"]?.body ?? null;
  const list = reports["macros list"]?.body ?? null;
  const check = reports["macros check"]?.body ?? null;
  const gear = reports["char gear"]?.body ?? null;

  const record = await gameKeys(id);
  const savedSpells = reports["char spells"]?.body ?? null;
  const spellsBody =
    view("char spells", () => (savedSpells ? currentSpells(savedSpells, binds, record) : null)) ?? null;
  const keyed = view("char spells", () => spellKeys(spellsBody)) ?? undefined;
  const coachV = view("binds coach", () => (coach ? coachView(coach, keyed) : null));
  const sent = keysSentSince(await recentPlans(), characterSpec(binds, list, coach, check), record);
  const labels = view("char spells", () => keyLabels(spellsBody)) ?? undefined;
  const learned = (spellsBody ? view("char spells", () => learnedSpells(spellsBody)) : null) ?? [];
  const keys = view("binds list", () => (binds ? [...keyRows(binds, coachV ? coach : null, labels, record, sent).values()] : null));
  const macros = view("macros list", () => (list ? macroViews(list, check) : null));
  const b = view("char gear", () => (gear ? banner(gear) : null));
  const petClass = PET_CLASSES.has(b?.classToken ?? "");
  const checkV = view("macros check", () => (check ? macroCheckView(check, petClass) : null));
  const unused = view("macros check", () => (check ? unusedView(check) : null));
  const folder = characterFolder(binds, list, coach, check);
  const sources = await getKeySources(id);
  const name = b ? b.name : folder ? visible(folder) : "This character";

  const who = b ? `level ${b.level ?? "?"} ${b.className ?? "character"}` : null;
  const suggested = view("macros check", () => suggestionsOf(check));
  const judged = (macros ?? []).map((macro) => ({
    macro,
    advice: macroAdvice(macro, checkV !== null, suggested?.get(`${macro.scope}:${macro.id}`), petClass),
  }));
  const verdicts: Record<string, MacroAdvice> = {};
  const assistant: Record<string, string> = {};
  for (const { macro, advice } of judged) {
    const at = `${macro.scope}:${macro.id}`;
    verdicts[at] = advice;
    const text = assistantText(macro, advice, learned, who);
    if (text !== null) assistant[at] = text;
  }
  const advice = fixFirst(coachV, judged, oldRanks(learned));
  const ideas = macros && coachV && !coachV.warning ? macroIdeas(macros, learned, coach, check) : null;

  const synced: Partial<Record<PageKind, string | null>> = {};
  for (const k of ["binds list", "binds coach", "macros list", "macros check"] as const) {
    synced[k] = reports[k]?.synced_at ?? null;
  }

  return (
    <div className="char-page kb-page" style={classStyle(b?.classToken ?? null)} data-testid="keybinds-page">
      <p className="private-note" data-testid="private-note">
        <span aria-hidden="true">🔒</span> Only you see this page.
        {isDemo() ? <> In this preview it shows a demo character.</> : null}
      </p>
      <div className="codex-bar">
        <Link href={`/c/${id}`} data-testid="back-to-character">
          ← Back to the character
        </Link>
      </div>
      <header className="page-head">
        <h1 data-testid="keybinds-title">Keybinds: {name}</h1>
      </header>
      <nav className="char-jump" aria-label="On this page">
        <a href="#keys">Keys</a>
        <a href="#advice">Fix first</a>
        <a href="#answers">Interrupts and defensives</a>
        <a href="#changes">Your changes</a>
        <a href="#macros">Macros</a>
        <Link href={`/c/${id}/keybinds/sheet`}>Cheat sheet</Link>
      </nav>
      <Workbench
        answers={<Answers list={answers(learned, coach && !coachV?.warning ? coach : null)} />}
        character={folder}
        characterSpec={characterSpec(binds, list, coach, check)}
        sources={sources}
        keys={keys}
        bindNotes={bindingNotes(binds?.notes)}
        macros={macros}
        check={checkV}
        coach={coachV}
        unused={unused}
        advice={advice}
        macroAdvice={verdicts}
        assistant={assistant}
        ideas={ideas}
        synced={synced}
        unreadable={[...unreadable]}
        sheetHref={`/c/${id}/keybinds/sheet`}
        planSetup={await planSetup()}
      />
      <CopyFromSlot characterId={id} />
      <SentHow />
    </div>
  );
}
