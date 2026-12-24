import { BATTLEHONED } from "@/lib/command";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { SignedOut } from "@/components/character/SignedOut";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { PageBanner } from "@/components/Scenery";
import { Deaths } from "@/components/practice/Deaths";
import { GoalEditor } from "@/components/practice/GoalEditor";
import { Killers } from "@/components/practice/Killers";
import { Segments } from "@/components/practice/Segments";
import { Goals, PracticePanel, Trends } from "@/components/practice/Views";
import { characterName, Subhead } from "@/components/practice/Subhead";
import { Creatures, NextGoals } from "@/components/practice/WorkOn";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { Panel } from "@/components/ui/Panel";
import { sentAt } from "@/components/ui/SyncedAt";
import { learnedSpells } from "@/lib/advice";
import { attempt } from "@/lib/character";
import { isDemo } from "@/lib/characters";
import { deathsView } from "@/lib/death-review";
import { killerGroups } from "@/lib/killers";
import { answers } from "@/lib/keyspells";
import { getMatchBook } from "@/lib/matchbook";
import { planSetup } from "@/lib/player";
import { goalChoices, trendsView } from "@/lib/practice";
import { getCharacterPractice } from "@/lib/practice-reports";
import { isPracticeBody, segmentsView } from "@/lib/practice-segments";
import { getCharacterReports } from "@/lib/reportstore";

import "../../character.css";
import "../../../practice.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Practice" };

interface Props {
  params: Promise<{ id: string }>;
}

/** The local Practice tab: what to work on, segments, targets, trends and goals. The season is with the opponents. */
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

  const name = await characterName(id);
  const choices = mapped?.ok && row ? goalChoices(row.body) : null;

  // The newest combat log's segments, from their own report (M27-12).
  const log = await getCharacterReports(id, ["log practice"], { checks: { "log practice": isPracticeBody } });
  const loaded = log.kind === "ok" ? log.reports["log practice"] : null;
  const segments = loaded?.report ? segmentsView(loaded.report) : null;

  const book = await getMatchBook(id);
  const groups = book.kind === "ok" ? killerGroups(book.matches, book.deaths) : [];
  const own = await getCharacterReports(id, ["char spells", "binds coach"]);
  const spellbook = own.kind === "ok" ? own.reports["char spells"].report : null;
  const learned = spellbook ? attempt(() => learnedSpells(spellbook)) : null;
  const coach = own.kind === "ok" ? own.reports["binds coach"].report : null;
  const answered = learned?.ok ? attempt(() => answers(learned.value, coach)) : null;
  const mine = answered?.ok ? answered.value : [];
  // M28-14: each death with what you cast and tried, against the spells on your bars.
  const deaths = loaded?.report ? deathsView(loaded.report, spellbook) : null;

  return (
    <PlanSetupProvider setup={await planSetup()}>
      <div className="practice-page" data-testid="practice-page">
        <PageBanner name="rune-hall" />
        <Subhead id={id} title="Practice" name={name} current="practice" demo={isDemo()} />

        <nav className="char-jump" aria-label="Your battlegrounds">
          <Link href={`/c/${id}/matches/last`}>Last battleground</Link>
          <Link href={`/c/${id}/matches`}>All history</Link>
          <Link href={`/c/${id}/opponents`}>Season and opponents</Link>
          {deaths ? <a href="#deaths">Your deaths</a> : null}
        </nav>

        {trends && choices ? <NextGoals view={trends} metrics={choices.metrics} /> : null}

        <Panel id="killers" title="What killed you">
          <Killers id={id} groups={groups} answers={mine} />
        </Panel>

        <Panel id="segments" title="Segments" synced={loaded ? sentAt(loaded.synced_at, loaded.unreadable) : null} className="report-panel">
          {segments ? (
            <Segments view={segments} />
          ) : (
            <EmptyReport words={[...BATTLEHONED, "log", "practice"]} label="Segments" unreadable={loaded?.unreadable} />
          )}
        </Panel>

        {segments?.segments.length ? (
          <Panel id="targets" title="What you practiced on">
            <Creatures view={segments} />
          </Panel>
        ) : null}

        {deaths ? (
          <Panel id="deaths" title="Your deaths" synced={loaded ? sentAt(loaded.synced_at, loaded.unreadable) : null} className="report-panel">
            <Deaths view={deaths} />
          </Panel>
        ) : null}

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

        <p className="muted small char-foot">
          Practice sessions and goals are kept by battlehoned on your computer and synced as they are. Nothing on this
          page changes them by itself: a change happens only on your computer.
        </p>
      </div>
    </PlanSetupProvider>
  );
}
