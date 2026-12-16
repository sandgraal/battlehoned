import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Simc } from "@/components/character/Panels";
import { ReportPanel } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { SimsSlot } from "@/components/character/slots/Sims";
import { SubPage } from "@/components/character/SubPage";
import { attempt, banner, simcView } from "@/lib/character";
import { getCharacter } from "@/lib/characters";
import { characterSpec } from "@/lib/keybinds";

import "../../character.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "SimulationCraft" };

export default async function SimcPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await getCharacter(id);
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") return <SignedOut />;
  const gear = result.reports["char gear"]?.body ?? null;
  const simc = result.reports["char simc"] ?? null;
  const b = gear ? attempt(() => banner(gear)) : null;
  const who = b?.ok ? b.value : null;
  const mapped = simc ? attempt(() => simcView(simc.body)) : null;
  const view = mapped?.ok ? mapped.value : null;
  const unreadable = result.unreadable.includes("char simc") || (simc !== null && view === null);

  return (
    <SubPage id={id} title="SimulationCraft" name={who?.name} classToken={who?.classToken} testId="simc-page">
      <ReportPanel
        id="simc"
        title="SimulationCraft profile"
        kind="char simc"
        character={characterSpec(gear, simc?.body) ?? who?.folder ?? null}
        synced={simc && !unreadable ? simc.synced_at : null}
        unreadable={unreadable}
      >
        {view ? <Simc view={view} /> : null}
      </ReportPanel>
      <SimsSlot characterId={id} />
    </SubPage>
  );
}
