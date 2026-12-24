import { BATTLEHONED } from "@/lib/command";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { SignedOut } from "@/components/character/SignedOut";
import { LooksBook } from "@/components/looks/LooksBook";
import { isLooksList, readLooks } from "@/components/looks/looks";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { SyncedAt, sentAt } from "@/components/ui/SyncedAt";
import { planSetup } from "@/lib/player";
import { getCharacterReports } from "@/lib/reportstore";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Looks" };

interface Props {
  params: Promise<{ id: string }>;
}

/** The saved looks, compared and edited (M27-21). The site renders no look. */
export default async function LooksPage({ params }: Props) {
  const { id } = await params;
  const result = await getCharacterReports(id, ["looks list"], { checks: { "looks list": isLooksList } });
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") return <SignedOut />;

  const list = result.reports["looks list"];
  const read = list.report ? readLooks(list.report) : null;

  return (
    <div data-testid="looks-page">
      <div className="page-head">
        <h1>Looks</h1>
        <p>
          <Link href={`/c/${id}`}>Back to the character</Link>
        </p>
        <SyncedAt at={sentAt(list.synced_at, list.unreadable)} />
      </div>

      {read === null ? (
        <EmptyReport words={[...BATTLEHONED, "looks", "list"]} label="Saved looks" unreadable={list.unreadable} />
      ) : null}
      {read?.damaged.length ? (
        <ul data-testid="looks-damaged">
          {read.damaged.map((d) => (
            <li key={d.file}>
              {d.file} could not be read: {d.error}
            </li>
          ))}
        </ul>
      ) : null}
      <PlanSetupProvider setup={await planSetup()}>
        <LooksBook id={id} looks={read?.looks ?? []} />
      </PlanSetupProvider>
    </div>
  );
}
