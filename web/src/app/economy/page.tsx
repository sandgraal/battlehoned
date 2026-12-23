import type { Metadata } from "next";
import Link from "next/link";

import { readRef, reportItems } from "@/components/economy/history";
import { ItemHistory } from "@/components/economy/ItemHistory";
import { SyncPrices } from "@/components/economy/SyncPrices";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { Market, PracticePanel } from "@/components/practice/Views";
import { attempt } from "@/lib/character";
import { isDemo } from "@/lib/characters";
import { planSetup } from "@/lib/player";
import { marketView } from "@/lib/practice";
import { getPlayerPractice, readPracticeReport, type MarketHistoryReport } from "@/lib/practice-reports";
import { getPlayerReports } from "@/lib/reportstore";

import "../c/character.css";
import "../practice.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Economy" };

interface Loaded {
  report: MarketHistoryReport | null;
  synced_at: string | null;
  unreadable: boolean;
}

/** The player's newest price report, or null when nobody is signed in. */
async function loadPrices(): Promise<Loaded | null> {
  const kind = "market history";
  if (isDemo()) {
    const demo = await getPlayerPractice();
    if (demo.kind !== "ok") return null;
    const row = demo.reports[kind] ?? null;
    return { report: row?.body ?? null, synced_at: row?.synced_at ?? null, unreadable: demo.unreadable.includes(kind) };
  }
  const result = await getPlayerReports([kind], {
    checks: { [kind]: (body: Record<string, unknown>) => readPracticeReport(kind, body) !== null },
  });
  return result.kind === "ok" ? result.reports[kind] : null;
}

/** The local Economy tab: price history per item, the sudden moves, and their charts. */
export default async function EconomyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const loaded = await loadPrices();
  if (!loaded) {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>Economy</h1>
        <p>
          Your price history is private to you. <Link href="/me">Sign in</Link> to see it.
        </p>
      </div>
    );
  }
  const { report } = loaded;
  const mapped = report ? attempt(() => marketView(report)) : null;
  const view = mapped?.ok ? mapped.value : null;
  const unreadable = loaded.unreadable || (mapped !== null && !mapped.ok);
  const asked = readRef(await searchParams);

  return (
    <PlanSetupProvider setup={await planSetup()}>
      <div className="practice-page" data-testid="economy-page">
        <header className="page-head">
          <p className="private-note" data-testid="private-note">
            <span aria-hidden="true">🔒</span> Only you see this page.
            {isDemo() ? " In this preview the prices are constructed, read by battlehoned from a made-up Auctionator file." : null}
          </p>
          <h1>Economy</h1>
          <p className="muted">Prices Auctionator saw on your auction house, as battlehoned kept them.</p>
        </header>
        <SyncPrices />
        {report && view ? <ItemHistory items={reportItems(report, view)} asked={asked} /> : null}
        <PracticePanel
          id="prices"
          title="Price history"
          kind="market history"
          synced={unreadable ? null : loaded.synced_at}
          unreadable={unreadable}
        >
          {view ? <Market view={view} /> : null}
        </PracticePanel>
      </div>
    </PlanSetupProvider>
  );
}
