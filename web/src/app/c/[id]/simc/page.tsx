import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Simc } from "@/components/character/Panels";
import { ReportPanel } from "@/components/character/ReportPanel";
import { SignedOut } from "@/components/character/SignedOut";
import { SimsSlot } from "@/components/character/slots/Sims";
import { SubPage } from "@/components/character/SubPage";
import { SimcChanges } from "@/components/simc/SimcChanges";
import { SimcGuide } from "@/components/simc/SimcGuide";
import { SimcOptions } from "@/components/simc/SimcOptions";
import { attempt, banner, paperdoll, rec, simcView, str, twinkView, type SimcView } from "@/lib/character";
import { getCharacter } from "@/lib/characters";
import { characterSpec } from "@/lib/keybinds";
import { getCharacterReports } from "@/lib/reportstore";
import { gearChanges, talentChanges } from "@/lib/simcsets";
import { isTalentsList, readTree, savedPlans } from "@/lib/talentplan";

import "../../character.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "SimulationCraft" };

/** What the synced reports say about the profile about to be run. */
function profileChecks(view: SimcView, report: unknown, level: number | null, worn: number | null) {
  const data = str(rec(rec(report).profile).data_build);
  const checks: { ok: boolean; text: string }[] = [];
  if (level !== null) checks.push({ ok: true, text: `Level ${level} at your last save.` });
  if (worn !== null) checks.push({ ok: worn > 0, text: `${worn} items worn.` });
  if (view.recordBuild && data) {
    checks.push(
      view.recordBuild === data
        ? { ok: true, text: `Your game and the simulator's data are both build ${data}.` }
        : {
            ok: false,
            text: `Your game saved this with build ${view.recordBuild}; the simulator's data is ${data}. Some items or talents may not load.`,
          },
    );
  }
  checks.push(
    view.leftOut.length
      ? { ok: false, text: "Some things were left out of the profile; they are listed under it." }
      : { ok: true, text: "Nothing was left out of the profile." },
  );
  return checks;
}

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

  const twink = result.reports["char twink"]?.body ?? null;
  const gearSets = twink ? attempt(() => gearChanges(twinkView(twink))) : null;
  const talentReports = await getCharacterReports(id, ["talents char", "talents list"], {
    checks: { "talents list": isTalentsList },
  });
  const talentSets =
    talentReports.kind === "ok"
      ? attempt(() =>
          talentChanges(
            readTree(talentReports.reports["talents char"].report),
            savedPlans(talentReports.reports["talents list"].report),
          ),
        )
      : null;
  const changes = [...(gearSets?.ok ? gearSets.value : []), ...(talentSets?.ok ? talentSets.value : [])];

  const doll = gear ? attempt(() => paperdoll(gear)) : null;
  const checks =
    view && !unreadable ? profileChecks(view, simc?.body, who?.level ?? null, doll?.ok ? doll.value.worn : null) : [];

  return (
    <SubPage id={id} title="SimulationCraft" name={who?.name} classToken={who?.classToken} testId="simc-page" picture="banner-simulation">
      <SimcGuide checks={checks} />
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
      {view && !unreadable ? <SimcChanges profile={view.text} changes={changes} /> : null}
      {view && !unreadable ? <SimcOptions profile={view.text} /> : null}
      <SimsSlot characterId={id} />
    </SubPage>
  );
}
