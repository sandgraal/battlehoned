import { BATTLEHONED } from "@/lib/command";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ReportPanel } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { SubPage } from "@/components/character/SubPage";
import { Talents } from "@/components/character/Talents";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { PurposeGuide, type PurposeFacts } from "@/components/talents/PurposeGuide";
import { TalentPlanner } from "@/components/talents/TalentPlanner";
import { InTerminal } from "@/components/ui/InTerminal";
import { LocalCommand } from "@/components/ui/LocalCommand";
import { SetupNote } from "@/components/ui/SetupNote";
import { killedBy, learnedSpells, logCasts, tooShortToTell } from "@/lib/advice";
import { attempt, banner, talentsView, type TalentsView } from "@/lib/character";
import { dataSource } from "@/lib/data";
import { getMatchBook } from "@/lib/matchbook";
import { className } from "@/lib/format";
import { characterSpec } from "@/lib/keybinds";
import { planSetup } from "@/lib/player";
import { getCharacterReports } from "@/lib/reportstore";
import { visible } from "@/lib/safetext";
import { classMatchups } from "@/lib/season";
import { allGoalLines, type OwnTalentData } from "@/lib/talentadvice";
import { scopeWords, sendWords } from "@/lib/syncwords";
import { isTalentsList, readTree, recordedPicks, savedPlans } from "@/lib/talentplan";

import "../../character.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Talents" };

interface Props {
  params: Promise<{ id: string }>;
}

/** This character's battleground figures, class counts only; null with none to read. */
async function pvpFacts(id: string): Promise<PurposeFacts["pvp"]> {
  try {
    const got = await dataSource().getHistory(id);
    if (got.kind !== "ok") return null;
    const counted = got.history.matches.filter((m) => m.status === "final");
    if (!counted.length) return null;
    return {
      matches: counted.length,
      wins: counted.filter((m) => m.result === "win").length,
      deaths: counted.reduce((n, m) => n + m.stats.deaths, 0),
      faced: classMatchups(counted)
        .slice(0, 3)
        .map((c) => ({ name: className(c.class), matches: c.matches })),
    };
  } catch {
    return null;
  }
}

/** The abilities that killed this character most in its synced matches. */
async function killers(id: string): Promise<{ ability: string; count: number }[]> {
  try {
    const book = await getMatchBook(id);
    return book.kind === "ok" ? killedBy(Object.values(book.deaths).flat()).top : [];
  } catch {
    return [];
  }
}

async function purposeFacts(id: string, view: TalentsView | null, own: Omit<OwnTalentData, "killers">): Promise<PurposeFacts> {
  return {
    spent: view?.spent ?? null,
    pool: view?.pool ?? null,
    held: view?.held ?? null,
    trees: view?.trees.map((t) => ({ label: t.label, spent: t.spent })) ?? [],
    lines: allGoalLines({ ...own, held: view?.held ?? null, killers: await killers(id) }),
    pvp: await pvpFacts(id),
  };
}

/**
 * A part of this page the computer has not sent. The setup note is only for a
 * computer that sends nothing of this character yet; the terminal corner holds
 * the steps: turn reports on for the character, make the report, send.
 */
function Missing({
  says,
  words,
  label,
  unreadable,
  sends,
  character,
}: {
  says: string;
  words: readonly string[];
  label: string;
  unreadable: boolean;
  /** The computer already sends reports of this character. */
  sends: boolean;
  character: string | null;
}) {
  return (
    <div data-testid="empty-report">
      {unreadable ? (
        <p>This could not be read. Update battlehoned on your computer and sync again.</p>
      ) : sends ? (
        <p className="muted">{says}</p>
      ) : (
        <SetupNote adds={says} />
      )}
      <InTerminal>
        <p className="small muted">Turn reports on for this character, if they are not:</p>
        <LocalCommand words={scopeWords("reports", character)} label="Turn on reports" />
        <LocalCommand words={words} label={label} switcher={false} />
        <p className="small muted">Then send:</p>
        <LocalCommand words={sendWords()} label="Send" switcher={false} />
      </InTerminal>
    </div>
  );
}

/** The character's class tree, the saved plans over it, and a plan to save (M27-17). */
export default async function TalentsPage({ params }: Props) {
  const { id } = await params;
  const result = await getCharacterReports(id, ["talents char", "talents list", "char gear", "char spells", "binds coach"], {
    checks: { "talents list": isTalentsList },
  });
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") return <SignedOut />;

  const character = result.reports["talents char"];
  const list = result.reports["talents list"];
  const mapped = character.report
    ? attempt(() => ({ tree: readTree(character.report), recorded: recordedPicks(character.report) }))
    : null;
  const tree = mapped?.ok ? mapped.value.tree : null;
  const unreadable = character.unreadable || (mapped !== null && !mapped.ok);
  const gear = result.reports["char gear"].report;
  const b = gear ? attempt(() => banner(gear)) : null;
  const who = b?.ok ? b.value : null;
  const saved = character.report ? attempt(() => talentsView(character.report, who ? gear : null)) : null;

  const spells = result.reports["char spells"].report;
  const learned = spells ? attempt(() => learnedSpells(spells)) : null;
  const coach = result.reports["binds coach"].report;
  const casts = coach ? attempt(() => logCasts(coach)) : null;
  const short = casts?.ok && casts.value ? tooShortToTell(coach, casts.value) !== null : false;
  const facts = await purposeFacts(id, saved?.ok ? saved.value : null, {
    tree,
    recorded: mapped?.ok ? mapped.value.recorded : null,
    plans: savedPlans(list.report).map((p) => ({ ...p, name: visible(p.name) })),
    spells: learned?.ok ? learned.value : [],
    casts: casts?.ok ? casts.value : null,
    castsShort: short,
  });

  const spec = characterSpec(gear, character.report) ?? who?.folder ?? null;
  const fetchWords = [...BATTLEHONED, "talents", "char", "--fetch", ...(spec ? ["--character", spec] : [])];

  const sends = Object.values(result.reports).some((r) => r.synced_at !== null);

  return (
    <SubPage id={id} title="Talents" name={who?.name} classToken={who?.classToken} testId="talents-page" picture="banner-talents">
      <PurposeGuide facts={facts} simcHref={`/c/${id}/simc`} />
      {saved?.ok ? (
        <ReportPanel
          id="talents"
          title="As saved in the game"
          kind="talents char"
          character={spec}
          synced={character.synced_at}
        >
          <Talents view={saved.value} trees={tree ? "folded" : "open"} fetchWords={fetchWords} />
        </ReportPanel>
      ) : null}
      {tree && mapped?.ok ? (
        <PlanSetupProvider setup={await planSetup()}>
          <TalentPlanner tree={tree} recorded={mapped.value.recorded} plans={savedPlans(list.report)} />
          {list.report === null ? (
            <Missing
              says="Your saved talent plans show here once your computer sends them."
              words={[...BATTLEHONED, "talents", "list"]}
              label="Saved plans"
              unreadable={list.unreadable}
              sends={sends}
              character={spec}
            />
          ) : null}
        </PlanSetupProvider>
      ) : character.report && !unreadable ? null : (
        // A report with no tree says so in its panel above, with the fix.
        <Missing
          says="Your talent tree shows here once the app on your computer sends it."
          words={fetchWords}
          label="Talent tree"
          unreadable={unreadable}
          sends={sends}
          character={spec}
        />
      )}
    </SubPage>
  );
}
