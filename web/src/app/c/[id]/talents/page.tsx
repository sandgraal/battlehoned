import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ReportPanel } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { SubPage } from "@/components/character/SubPage";
import { Talents } from "@/components/character/Talents";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { TalentPlanner } from "@/components/talents/TalentPlanner";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { attempt, banner, talentsView } from "@/lib/character";
import { characterSpec } from "@/lib/keybinds";
import { planSetup } from "@/lib/player";
import { getCharacterReports } from "@/lib/reportstore";
import { isTalentsList, readTree, recordedPicks, savedPlans } from "@/lib/talentplan";

import "../../character.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Talents" };

interface Props {
  params: Promise<{ id: string }>;
}

/** The character's class tree, the saved plans over it, and a plan to save (M27-17). */
export default async function TalentsPage({ params }: Props) {
  const { id } = await params;
  const result = await getCharacterReports(id, ["talents char", "talents list", "char gear"], {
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

  return (
    <SubPage id={id} title="Talents" name={who?.name} classToken={who?.classToken} testId="talents-page">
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
            <EmptyReport words={["uv", "run", "wowlab", "talents", "list"]} label="Saved plans" unreadable={list.unreadable} />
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
            words={["uv", "run", "wowlab", "talents", "char", "--fetch"]}
            label="Talent tree"
            scope={character.report && !unreadable ? null : "reports"}
            unreadable={unreadable}
          />
        </>
      )}
    </SubPage>
  );
}
