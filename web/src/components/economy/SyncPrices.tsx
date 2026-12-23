import { BATTLEHONED } from "@/lib/command";
import { Panel } from "@/components/ui/Panel";
import { PlanAction } from "@/components/ui/PlanAction";

/**
 * "Sync from Auctionator" (M27-16): the `market_sync` plan, live once M27-10
 * adds the kind; until then only the command shows.
 */
export function SyncPrices() {
  return (
    <Panel title="Sync from Auctionator">
      <p>
        Copies the prices the Auctionator addon saved on your computer into your price history, so the days
        Auctionator drops are kept. Auctionator’s file is not changed. The prices here update at your next sync.
      </p>
      <PlanAction
        kind="market_sync"
        body={{}}
        words={[...BATTLEHONED, "market", "sync"]}
        label="Sync from Auctionator"
      />
    </Panel>
  );
}
