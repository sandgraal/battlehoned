import type { Metadata } from "next";

import { Market, PracticePanel } from "@/components/practice/Views";
import { attempt } from "@/lib/character";
import { isDemo } from "@/lib/characters";
import { marketView } from "@/lib/practice";
import { getPlayerPractice } from "@/lib/practice-reports";

import "../c/character.css";
import "../practice.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Economy" };

/** The local Economy tab: price history per item, and the sudden moves. */
export default async function EconomyPage() {
  const result = await getPlayerPractice();
  if (result.kind !== "ok") {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>Economy</h1>
        <p>Your price history is private to you, and this page does not show signed-in data yet.</p>
      </div>
    );
  }
  const unreadable = new Set(result.unreadable);
  const row = result.reports["market history"] ?? null;
  const mapped = row ? attempt(() => marketView(row.body)) : null;
  if (mapped && !mapped.ok) unreadable.add("market history");
  const view = mapped?.ok ? mapped.value : null;

  return (
    <div className="practice-page" data-testid="economy-page">
      <header className="page-head">
        <p className="private-note" data-testid="private-note">
          <span aria-hidden="true">🔒</span> Only you see this page.
          {isDemo() ? " In this preview the prices are constructed, read by wowlab from a made-up Auctionator file." : null}
        </p>
        <h1>Economy</h1>
        <p className="muted">Prices Auctionator saw on your auction house, as wowlab kept them.</p>
      </header>
      <PracticePanel
        id="prices"
        title="Price history"
        kind="market history"
        synced={unreadable.has("market history") ? null : (row?.synced_at ?? null)}
        unreadable={unreadable.has("market history")}
      >
        {view ? <Market view={view} /> : null}
      </PracticePanel>
    </div>
  );
}
