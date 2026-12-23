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
import { EmptyReport } from "@/components/ui/EmptyReport";
import { killedBy, learnedSpells, logCasts } from "@/lib/advice";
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
    trees: view?.trees.map((t) => ({ label: t.label, spent: t.spent })) ?? [],
    lines: allGoalLines({ ...own, killers: await killers(id) }),
    pvp: await pvpFacts(id),
  };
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
  const facts = await purposeFacts(id, saved?.ok ? saved.value : null, {
    tree,
    recorded: mapped?.ok ? mapped.value.recorded : null,
    plans: savedPlans(list.report).map((p) => ({ ...p, name: visible(p.name) })),
    spells: learned?.ok ? learned.value : [],
    casts: casts?.ok ? casts.value : null,
  });

  return (
    <SubPage id={id} title="Talents" name={who?.name} classToken={who?.classToken} testId="talents-page" picture="banner-talents">
      <PurposeGuide facts={facts} simcHref={`/c/${id}/simc`} />
      {saved?.ok ? (
        <ReportPanel
          id="talents"
          title="As saved in the game"
          kind="talents char"
          character={characterSpec(gear, character.report) ?? who?.folder ?? null}
          synced={character.synced_at}
        >
          <Talents view={saved.value} trees={tree ? "folded" : "open"} />
        </ReportPanel>
      ) : null}
      {tree && mapped?.ok ? (
        <PlanSetupProvider setup={await planSetup()}>
          <TalentPlanner tree={tree} recorded={mapped.value.recorded} plans={savedPlans(list.report)} />
          {list.report === null ? (
            <EmptyReport words={[...BATTLEHONED, "talents", "list"]} label="Saved plans" unreadable={list.unreadable} />
          ) : null}
        </PlanSetupProvider>
      ) : (
        <>
          {character.report && !unreadable ? (
            <p data-testid="talents-no-tree">
              The report holds no tree to draw: your computer read this character without the game&apos;s talent tables.
              This downloads them:
            </p>
          ) : null}
          <EmptyReport
            words={[...BATTLEHONED, "talents", "char", "--fetch"]}
            label="Talent tree"
            scope={character.report && !unreadable ? null : "reports"}
            unreadable={unreadable}
          />
        </>
      )}
    </SubPage>
  );
}
