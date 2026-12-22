import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { classStyle } from "@/components/character/Banner";
import { SignedOut } from "@/components/character/SignedOut";
import { CopyFromSlot } from "@/components/keybinds/slots/CopyFrom";
import { Answers } from "@/components/keybinds/Answers";
import { IntentNote } from "@/components/keybinds/IntentNote";
import { Workbench } from "@/components/keybinds/Workbench";
import { attempt, banner } from "@/lib/character";
import { getCharacter, getKeySources, isDemo } from "@/lib/characters";
import { planSetup } from "@/lib/player";
import { assistantText, fixFirst, keyLabels, learnedSpells, macroAdvice, macroIdeas, oldRanks, suggestionsOf, type MacroAdvice } from "@/lib/advice";
import { answers } from "@/lib/keyspells";
import { intentView } from "@/lib/intent";
import { characterFolder, characterSpec, coachView, keyRows, macroCheckView, macroViews, unusedView } from "@/lib/keybinds";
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
 * proposal file the player downloads and applies with wowlab; the site never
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

  const coachV = view("binds coach", () => (coach ? coachView(coach) : null));
  const spellsBody = reports["char spells"]?.body ?? null;
  const labels = view("char spells", () => keyLabels(spellsBody)) ?? undefined;
  const learned = (spellsBody ? view("char spells", () => learnedSpells(spellsBody)) : null) ?? [];
  const intent = view("char binds", () => intentView(reports["char binds"]?.body ?? null));
  const keys = view("binds list", () =>
    binds
      ? [...keyRows(binds, coachV ? coach : null, labels).values()].map((row) => {
          const lines = intent?.byKey[row.key];
          return lines ? { ...row, intent: lines } : row;
        })
      : null,
  );
  const macros = view("macros list", () => (list ? macroViews(list, check) : null));
  const checkV = view("macros check", () => (check ? macroCheckView(check) : null));
  const unused = view("macros check", () => (check ? unusedView(check) : null));
  const b = view("char gear", () => (gear ? banner(gear) : null));
  const folder = characterFolder(binds, list, coach, check);
  const sources = await getKeySources(id);
  const name = b ? b.name : folder ? visible(folder) : "This character";

  const who = b ? `level ${b.level ?? "?"} ${b.className ?? "character"}` : null;
  const suggested = view("macros check", () => suggestionsOf(check));
  const judged = (macros ?? []).map((macro) => ({
    macro,
    advice: macroAdvice(macro, checkV !== null, suggested?.get(`${macro.scope}:${macro.id}`)),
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
        <p className="muted">
          The keys and macros as the game saved them at the last logout or /reload, read by wowlab on your computer and
          synced by the companion.
        </p>
      </header>
      <nav className="char-jump" aria-label="On this page">
        <a href="#advice">Fix first</a>
        <a href="#answers">Interrupts and defensives</a>
        <a href="#keys">Keys</a>
        <a href="#changes">Your changes</a>
        <a href="#macros">Macros</a>
        <Link href={`/c/${id}/keybinds/sheet`}>Cheat sheet</Link>
      </nav>
      <Answers list={answers(learned, coach && !coachV?.warning ? coach : null)} />
      <Workbench
        character={folder}
        characterSpec={characterSpec(binds, list, coach, check)}
        sources={sources}
        keys={keys}
        bindNotes={(binds?.notes ?? []).filter((n): n is string => typeof n === "string").map(visible)}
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
      {intent ? <IntentNote view={intent} /> : null}
      <CopyFromSlot characterId={id} />
    </div>
  );
}
