import type { Metadata } from "next";
import { headers } from "next/headers";

import { PlanSetupProvider } from "@/components/PlanSetup";
import { Roster } from "@/components/roster/Roster";
import styles from "@/components/roster/roster.module.css";
import { PageBanner } from "@/components/Scenery";
import { planSetup } from "@/lib/player";
import { lookupListed } from "@/lib/listed";
import { clientKey } from "@/lib/ratelimit";
import { getRoster } from "@/lib/roster";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "My characters" };

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function MyCharactersPage({ searchParams }: Props) {
  const query = await searchParams;
  const result = await getRoster();
  // Started here and awaited inside each card, so the page streams.
  const answers = result.kind === "ok" ? lookupListed(result.listed ?? [], { key: clientKey(await headers()) }) : undefined;
  return (
    <>
      <div className={styles.banner}>
        <PageBanner name="throne-room" />
      </div>
      <PlanSetupProvider setup={await planSetup()}>
        <Roster result={result} answers={answers} justSignedIn={query.signin === "ok"} />
      </PlanSetupProvider>
    </>
  );
}
