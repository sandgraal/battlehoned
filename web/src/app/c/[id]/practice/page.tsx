import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SignedOut } from "@/components/character/SignedOut";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { PageBanner } from "@/components/Scenery";
import { GoalEditor } from "@/components/practice/GoalEditor";
import { Segments } from "@/components/practice/Segments";
import { Goals, PracticePanel, Season, Trends } from "@/components/practice/Views";
import { characterName, Subhead } from "@/components/practice/Subhead";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { Panel } from "@/components/ui/Panel";
import { attempt } from "@/lib/character";
import { isDemo } from "@/lib/characters";
import { dataSource } from "@/lib/data";
import { planSetup } from "@/lib/player";
import { goalChoices, trendsView } from "@/lib/practice";
import { getCharacterPractice } from "@/lib/practice-reports";
import { isPracticeBody, segmentsView } from "@/lib/practice-segments";
import { getCharacterReports } from "@/lib/reportstore";
import { seasonView } from "@/lib/season";

import "../../character.css";
import "../../../practice.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Practice" };

interface Props {
  params: Promise<{ id: string }>;
}

/** The local Practice tab: segments, trends and goals, and the season from synced matches. */
export default async function PracticePage({ params }: Props) {
  const { id } = await params;
  const result = await getCharacterPractice(id);
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") return <SignedOut />;

  const unreadable = new Set(result.unreadable);
  const row = result.reports["log practice-trends"] ?? null;
  const mapped = row ? attempt(() => trendsView(row.body)) : null;
  if (mapped && !mapped.ok) unreadable.add("log practice-trends");
  const trends = mapped?.ok ? mapped.value : null;
  const synced = unreadable.has("log practice-trends") ? null : (row?.synced_at ?? null);

  const history = await dataSource().getHistory(id);
  const season = history.kind === "ok" ? attempt(() => seasonView(history.history.matches)) : null;
  const name = await characterName(id);
  const choices = mapped?.ok && row ? goalChoices(row.body) : null;

  // The newest combat log's segments, from their own report (M27-12).
  const log = await getCharacterReports(id, ["log practice"], { checks: { "log practice": isPracticeBody } });
  const loaded = log.kind === "ok" ? log.reports["log practice"] : null;
  const segments = loaded?.report ? segmentsView(loaded.report) : null;

  return (
    <PlanSetupProvider setup={await planSetup()}>
      <div className="practice-page" data-testid="practice-page">
        <PageBanner name="rune-hall" />
        <Subhead id={id} title="Practice" name={name} current="practice" demo={isDemo()} />

        <Panel id="segments" title="Segments" synced={loaded?.synced_at ?? null} className="report-panel">
          {segments ? (
            <Segments view={segments} />
          ) : (
            <EmptyReport words={["wowlab", "log", "practice"]} label="Segments" unreadable={loaded?.unreadable} />
          )}
        </Panel>

        <PracticePanel
          id="trends"
          title="Trends"
          kind="log practice-trends"
          synced={synced}
          unreadable={unreadable.has("log practice-trends")}
        >
          {trends ? <Trends view={trends} /> : null}
        </PracticePanel>

        <PracticePanel
          id="goals"
          title="Goals"
          kind="log practice-trends"
          synced={synced}
          unreadable={unreadable.has("log practice-trends")}
        >
          {trends ? <Goals view={trends} /> : null}
          {choices ? <GoalEditor metrics={choices.metrics} goals={choices.goals} /> : null}
        </PracticePanel>

        <section id="season" className="panel" aria-labelledby="season-title" data-testid="panel-season">
          <h2 id="season-title">Season</h2>
          {season?.ok ? (
            <Season view={season.value} />
          ) : season ? (
            <p className="muted">The synced matches could not be read.</p>
          ) : (
            <p className="muted">Sign in to see your battlegrounds.</p>
          )}
        </section>

        <p className="muted small char-foot">
          Practice sessions and goals are kept by wowlab on your computer and synced as they are. Nothing on this
          page changes them by itself: a change happens only on your computer.
        </p>
      </div>
    </PlanSetupProvider>
  );
}
