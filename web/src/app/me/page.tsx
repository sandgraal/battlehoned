import type { Metadata } from "next";
import { cookies } from "next/headers";

import { SignedInPanel } from "@/components/account/SignedInPanel";
import { SignInButton, SignInFailure } from "@/components/account/SignIn";
import { HistoryView } from "@/components/HistoryView";
import { LiveMatches } from "@/components/LiveRecaps";
import { readAccount } from "@/lib/account";
import { ACCESS_COOKIE } from "@/lib/authRoutes";
import { companionSite } from "@/lib/companion";
import { dataSource, supabaseConfig } from "@/lib/data";
import { liveRecapFromSummary, type LiveSetup } from "@/lib/live";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "My matches" };

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function MePage({ searchParams }: Props) {
  const query = await searchParams;
  const signin = typeof query.signin === "string" ? query.signin : undefined;
  // Only `/me` reads the session; it is sent `private, no-store`.
  const config = supabaseConfig(process.env);
  if (config) {
    const account = await readAccount(config, (await cookies()).get(ACCESS_COOKIE)?.value);
    if (account) {
      return <SignedInPanel account={account} justSignedIn={signin === "ok"} site={companionSite(config)} />;
    }
  }
  const source = dataSource();
  const result = await source.getHistory();
  if (result.kind === "signed-out") {
    // No session, so no live subscription either (M26-08).
    return (
      <>
        <div className="page-head" data-testid="signed-out">
          <h1>My matches</h1>
          <SignInFailure word={signin} />
          <p>Sign in to claim your characters and manage your account.</p>
          <SignInButton />
        </div>
        <LiveMatches setup={{ kind: "off", reason: "signed-out" }} initial={[]} />
      </>
    );
  }
  // A history with no session is the demo's: no subscription is made. The
  // signed-in case (`kind: "on"`, the player's id and access token) is not
  // wired yet. The live list starts from the rendered recaps, so
  // a final pushed live replaces its provisional row in place.
  const live: LiveSetup = { kind: "off", reason: source.mode === "demo" ? "demo" : "signed-out" };
  const initial = result.history.matches.map((m) => liveRecapFromSummary(m));
  return (
    <>
      <SignInFailure word={signin} />
      <HistoryView history={result.history} live={<LiveMatches setup={live} initial={initial} />} />
    </>
  );
}
