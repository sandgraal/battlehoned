import { headers } from "next/headers";

import { Panel } from "@/components/ui/Panel";
import { compareWithBlizzard } from "@/lib/compare";
import { clientKey } from "@/lib/ratelimit";

import { BnetCompare } from "./BnetCompare";

/** Fetch this character from Blizzard and compare its gear with the synced one. */
export function BnetSlot({ characterId }: { characterId: string }) {
  async function fetchAndCompare() {
    "use server";
    // Ownership is checked again inside: a server action can be called by anyone.
    return compareWithBlizzard(characterId, clientKey(await headers()));
  }
  return (
    <Panel id="bnet" title="Compare with Blizzard">
      <p className="muted small">
        Blizzard shows the public profile as of the last logout; the gear above is what your own computer saved. Data
        from Blizzard Entertainment.
      </p>
      <BnetCompare action={fetchAndCompare} />
    </Panel>
  );
}
