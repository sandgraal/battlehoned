import type { Metadata } from "next";

import { MergeForm } from "@/components/addons/MergeForm";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { planSetup } from "@/lib/player";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Merge settings" };

export default async function MergeSettingsPage() {
  return (
    <PlanSetupProvider setup={await planSetup()}>
      <div data-testid="merge-page">
        <h1>Merge settings</h1>
        <p>
          Merge one SavedVariables file into another character&apos;s, by key.
          An expert form: it builds the plan, shows it whole, and queues it for
          your computer to apply, never for this site to write.
        </p>
        <MergeForm />
      </div>
    </PlanSetupProvider>
  );
}
