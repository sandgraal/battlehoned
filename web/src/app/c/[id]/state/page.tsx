import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SignedOut } from "@/components/character/SignedOut";
import { characterName, Subhead } from "@/components/practice/Subhead";
import { DesiredState, PracticePanel } from "@/components/practice/Views";
import { attempt } from "@/lib/character";
import { isDemo } from "@/lib/characters";
import { stateView } from "@/lib/practice";
import { getCharacterPractice } from "@/lib/practice-reports";
import { SETTINGS_CHECK } from "@/lib/settingsCheck";

import "../../character.css";
import "../../../practice.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: SETTINGS_CHECK };

interface Props {
  params: Promise<{ id: string }>;
}

/** The local desired-state card, as a read-only list of every drifted setting. */
export default async function StatePage({ params }: Props) {
  const { id } = await params;
  const result = await getCharacterPractice(id);
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") return <SignedOut />;

  const unreadable = new Set(result.unreadable);
  const row = result.reports["state plan"] ?? null;
  const mapped = row ? attempt(() => stateView(row.body)) : null;
  if (mapped && !mapped.ok) unreadable.add("state plan");
  const view = mapped?.ok ? mapped.value : null;
  const name = await characterName(id);

  return (
    <div className="practice-page" data-testid="state-page">
      <Subhead id={id} title={SETTINGS_CHECK} name={name} current="state" demo={isDemo()} />
      <PracticePanel
        id="drift"
        title="Where the game differs"
        kind="state plan"
        synced={unreadable.has("state plan") ? null : (row?.synced_at ?? null)}
        unreadable={unreadable.has("state plan")}
      >
        {view ? <DesiredState view={view} /> : null}
      </PracticePanel>
    </div>
  );
}
