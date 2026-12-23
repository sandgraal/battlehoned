import type { Metadata } from "next";
import Link from "next/link";

import { ShareStrings } from "@/components/share/ShareStrings";
import { getFlavors } from "@/lib/flavors";
import { planSetup } from "@/lib/player";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Share strings" };

/** What a pasted share string holds, decoded on your own computer (M27-26). */
export default async function ShareStringsPage() {
  const setup = await planSetup();
  const flavors = setup.kind === "on" ? await getFlavors() : [];
  return (
    <div data-testid="share-page">
      <p className="private-note">
        <span aria-hidden="true">🔒</span> What you paste and what comes back stay between you and your own computer.
      </p>
      <h1>Share strings</h1>
      <p className="muted">
        Paste a string an addon gave you (an ElvUI profile, a WeakAura, a CVar profile). Your own computer decodes it and the answer comes
        back here as text. The site never decodes a string itself.
      </p>
      {setup.kind === "off" ? (
        <p data-testid="signed-out">
          Decoding happens on your computer, so it needs your account. <Link href="/me">Sign in</Link>, or run{" "}
          <code>battlehoned share show</code> there. A string is still checked here first.
        </p>
      ) : null}
      <ShareStrings setup={setup} flavors={flavors} />
    </div>
  );
}
