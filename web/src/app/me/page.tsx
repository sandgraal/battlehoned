import type { Metadata } from "next";

import { HistoryView } from "@/components/HistoryView";
import { LiveMatches } from "@/components/LiveRecaps";
import { dataSource } from "@/lib/data";
import { liveRecapFromSummary, type LiveSetup } from "@/lib/live";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "My matches" };

export default async function MePage() {
  const source = dataSource();
  const result = await source.getHistory();
  if (result.kind === "signed-out") {
    // No session, so no live subscription either (M26-08).
    return (
      <>
        <div className="page-head" data-testid="signed-out">
          <h1>My matches</h1>
          <p>
            Sign-in is not open yet. Invited players will be able to see their match history here
            soon.
          </p>
        </div>
        <LiveMatches setup={{ kind: "off", reason: "signed-out" }} initial={[]} />
      </>
    );
  }
  // A history with no session is the demo's: no subscription is made. The
  // signed-in case (`kind: "on"`, the player's id and access token) arrives
  // with sign-in (M26-09). The live list starts from the rendered recaps, so
  // a final pushed live replaces its provisional row in place.
  const live: LiveSetup = { kind: "off", reason: source.mode === "demo" ? "demo" : "signed-out" };
  const initial = result.history.matches.map((m) => liveRecapFromSummary(m));
  return (
    <HistoryView history={result.history} live={<LiveMatches setup={live} initial={initial} />} />
  );
}
