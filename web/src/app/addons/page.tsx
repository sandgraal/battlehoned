import type { Metadata } from "next";

import { AddonsView } from "@/components/addons/AddonsView";
import { flavorView } from "@/lib/addons";
import { getAddons } from "@/lib/addons-data";
import { dataSource } from "@/lib/data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Addons" };

export default async function AddonsPage() {
  const result = await getAddons(dataSource().mode);
  if (result.kind === "signed-out") {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>Addons</h1>
        <p>
          Sign-in is not open yet. Invited players will see the addons their computer reports here soon.
        </p>
      </div>
    );
  }
  const now = new Date();
  return <AddonsView flavors={result.flavors.map((f) => flavorView(f, now))} syncedAt={result.syncedAt} />;
}
