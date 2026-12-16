import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Timeline } from "@/components/character/Panels";
import { ReportPanel } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { SubPage } from "@/components/character/SubPage";
import { attempt, banner, timelineView } from "@/lib/character";
import { getCharacter } from "@/lib/characters";
import { characterSpec } from "@/lib/keybinds";

import "../../character.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Timeline" };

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

  return (
    <SubPage id={id} title="Timeline" name={who?.name} classToken={who?.classToken} testId="timeline-page">
      <ReportPanel
        id="timeline"
        title="Every save"
        kind="char history"
        character={characterSpec(gear, history?.body) ?? who?.folder ?? null}
        synced={history && !unreadable ? history.synced_at : null}
        unreadable={unreadable}
      >
        {view ? <Timeline view={view} /> : null}
      </ReportPanel>
    </SubPage>
  );
}
