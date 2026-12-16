import type { Metadata } from "next";
import Link from "next/link";

import { AddonsView } from "@/components/addons/AddonsView";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { flavorView } from "@/lib/addons";
import { getAddons } from "@/lib/addons-data";
import { dataSource } from "@/lib/data";
import { recentPlans } from "@/lib/planstate-server";
import { planSetup } from "@/lib/player";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Addons" };

export default async function AddonsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  const sp = (await searchParams) ?? {};
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);
  const result = await getAddons(dataSource().mode);
  if (result.kind === "signed-out") {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>Addons</h1>
        <p>
          The addons your computer reports are private to you. <Link href="/me">Sign in</Link> to see them.
        </p>
      </div>
    );
  }
  const now = new Date();
  return (
    <PlanSetupProvider setup={await planSetup()}>
      <AddonsView flavors={result.flavors.map((f) => flavorView(f, now))} syncedAt={result.syncedAt} plans={await recentPlans()} folder={one(sp.folder)} addon={one(sp.addon)} />
    </PlanSetupProvider>
  );
}
