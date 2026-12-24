import { BATTLEHONED } from "@/lib/command";
import type { Metadata } from "next";
import Link from "next/link";

import { Explorer } from "@/components/explorer/Explorer";
import { Panel } from "@/components/ui/Panel";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { LocalCommand } from "@/components/ui/LocalCommand";
import { getFlavors } from "@/lib/flavors";
import { getGaps } from "@/lib/explorer";
import { planSetup } from "@/lib/player";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Explorer" };

function bytes(n: number): string {
  return n < 1024 * 1024 ? `${Math.round(n / 1024).toLocaleString("en-US")} KiB` : `${(n / 1024 / 1024).toFixed(1)} MiB`;
}

/** What each file in your game folder is: asked of your own PC, private to you (M27-24). */
export default async function ExplorerPage() {
  const on = (await planSetup()).kind === "on";
  const gaps = on ? await getGaps() : null;
  const flavors = on ? await getFlavors() : [];
  return (
    <div data-testid="explorer-page">
      <p className="private-note" data-testid="private-note">
        <span aria-hidden="true">🔒</span> Only you see this page.
      </p>
      <h1>Explorer</h1>
      <p className="muted">What each file in your game folder is. The site asks your own computer; it never reads your folder itself.</p>

      {!on ? (
        <div data-testid="signed-out">
          <p>
            The Explorer reads your own game folder through your computer, so it needs your account. <Link href="/me">Sign in</Link> and set
            up the companion.
          </p>
          <details className="backup-fold">
            <summary>Advanced: run it from a terminal</summary>
            <LocalCommand words={[...BATTLEHONED, "tree", "--explain"]} label="Explorer" />
          </details>
        </div>
      ) : (
        <Panel id="tree" title="Look in a folder">
          <Explorer flavors={flavors} />
        </Panel>
      )}

      {on && gaps ? (
        <Panel id="gaps" title="Gaps" synced={gaps.kind === "ok" ? (gaps.view ? (gaps.view.syncedAt ?? undefined) : null) : gaps.kind === "unreadable" ? gaps.syncedAt : undefined}>
          {gaps.kind === "ok" && gaps.view ? (
            <>
              <p data-testid="gaps-total">
                {gaps.view.files.toLocaleString("en-US")} files ({bytes(gaps.view.bytes)}) that the file map describes only in general.
                {gaps.view.truncated ? " The list is cut short." : ""}
              </p>
              <ul data-testid="gaps-list">
                {gaps.view.groups.map((g, i) => (
                  <li key={i}>
                    <strong>{g.name}</strong> ({g.kind}): {g.places.toLocaleString("en-US")} places, {g.files.toLocaleString("en-US")} files,{" "}
                    {bytes(g.bytes)}
                    {g.note ? ` - ${g.note}` : ""}
                    {g.examples.length ? <span className="small muted"> e.g. {g.examples.join(", ")}</span> : null}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <EmptyReport words={[...BATTLEHONED, "sync"]} label="Send now" sends unreadable={gaps.kind === "unreadable"} />
          )}
        </Panel>
      ) : null}
    </div>
  );
}
