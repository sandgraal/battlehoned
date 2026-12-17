import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EmptyArt } from "@/components/Art";
import { Timeline } from "@/components/character/Panels";
import { ReportPanel } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { SubPage } from "@/components/character/SubPage";
import { CodexBook } from "@/components/timeline/CodexBook";
import { LookBack } from "@/components/timeline/LookBack";
import { ShareStory } from "@/components/timeline/ShareStory";
import { TimeMachine } from "@/components/timeline/TimeMachine";
import { attempt, banner, paperdoll, timelineView, todayView, type TimelineView } from "@/lib/character";
import { getCharacter } from "@/lib/characters";
import { battleDays, highlights, thenViews } from "@/lib/chronicle";
import { dataSource } from "@/lib/data";
import { characterSpec } from "@/lib/keybinds";
import type { CharGearReport } from "@/lib/reports";
import { MAX_MOMENTS, type Story } from "@/lib/story";
import type { MatchSummary } from "@/lib/types";

import "../../character.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Timeline" };

/** This character's matches; null when they cannot be read. */
async function ownMatches(id: string): Promise<MatchSummary[] | null> {
  try {
    const got = await dataSource().getHistory(id);
    return got.kind === "ok" ? got.history.matches : null;
  } catch {
    return null;
  }
}

const wholeOrNull = (n: number | null | undefined) => (typeof n === "number" ? Math.round(n) : null);

/** Everything a share could hold; the player's ticks cut it down in the browser. */
function fullStory(view: TimelineView, gear: CharGearReport | null, matches: MatchSummary[]): Story {
  const b = gear ? attempt(() => banner(gear)) : null;
  const doll = gear ? attempt(() => paperdoll(gear)) : null;
  const today = gear ? attempt(() => todayView(gear)) : null;
  const counted = matches.filter((m) => m.status === "final");
  const slots = doll?.ok ? [...doll.value.left, ...doll.value.right, ...doll.value.bottom] : [];
  return {
    name: b?.ok ? b.value.name : null,
    cls: b?.ok ? b.value.classToken : null,
    level: view.levelTo,
    // Whole numbers: a shared story accepts nothing else.
    itemLevel: wholeOrNull(view.points[view.points.length - 1]?.itemLevel),
    saves: view.entries.length,
    from: view.points[0]?.savedAt || null,
    to: view.points[view.points.length - 1]?.savedAt || null,
    moments: view.entries.slice(0, MAX_MOMENTS).map((e) => {
      const professions = e.changes.filter((c) => c.kind === "profession").map((c) => c.text);
      const words = e.first
        ? [`The story begins at level ${e.level ?? "?"}`]
        : [...highlights(e), ...professions.slice(0, 2)];
      return { at: e.savedAt, text: words.join(" · ") || `Level ${e.level ?? "?"}, item level ${e.itemLevel}` };
    }),
    gear: slots.flatMap((s) => (s.empty || !s.name ? [] : [{ slot: s.slotName, name: s.name, itemLevel: wholeOrNull(s.itemLevel) }])),
    professions: today?.ok ? today.value.professions.map((p) => `${p.name} ${p.rank ?? "?"}`) : [],
    battles: counted.length
      ? {
          matches: counted.length,
          wins: counted.filter((m) => m.result === "win").length,
          losses: counted.filter((m) => m.result === "loss").length,
        }
      : null,
  };
}

export default async function TimelinePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await getCharacter(id);
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") return <SignedOut />;
  const gear = result.reports["char gear"]?.body ?? null;
  const history = result.reports["char history"] ?? null;
  const b = gear ? attempt(() => banner(gear)) : null;
  const who = b?.ok ? b.value : null;
  const mapped = history ? attempt(() => timelineView(history.body)) : null;
  const view = mapped?.ok ? mapped.value : null;
  const unreadable = result.unreadable.includes("char history") || (history !== null && view === null);
  const matches = view ? await ownMatches(id) : null;
  const then = history && view ? attempt(() => thenViews(history.body, who ? gear : null)) : null;

  return (
    <SubPage id={id} title="Timeline" name={who?.name} classToken={who?.classToken} testId="timeline-page" picture="banner-timeline">
      {view ? null : <EmptyArt name="timeline" />}
      <ReportPanel
        id="timeline"
        title="Your story so far"
        kind="char history"
        character={characterSpec(gear, history?.body) ?? who?.folder ?? null}
        synced={history && !unreadable ? history.synced_at : null}
        unreadable={unreadable}
      >
        {view ? (
          <>
            <Timeline view={view} days={battleDays(matches ?? [])} seenKey={`wl-timeline-seen:${id}`} />
            {matches === null ? (
              <p className="small muted">Your battlegrounds could not be read, so the story shows your saves only.</p>
            ) : null}
          </>
        ) : null}
      </ReportPanel>
      {then?.ok && view ? (
        <>
          <TimeMachine saves={then.value} codexHref="#look-back" />
          <ShareStory full={fullStory(view, who ? gear : null, matches ?? [])} />
        </>
      ) : null}
      <LookBack>
        <CodexBook result={result} />
      </LookBack>
    </SubPage>
  );
}
