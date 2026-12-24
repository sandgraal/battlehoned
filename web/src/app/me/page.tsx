import type { Metadata } from "next";
import { cookies } from "next/headers";

import { SignedInPanel } from "@/components/account/SignedInPanel";
import { SignInButton, SignInFailure } from "@/components/account/SignIn";
import { HistoryView } from "@/components/HistoryView";
import { LiveMatches } from "@/components/LiveRecaps";
import { readAccount } from "@/lib/account";
import { companionSite } from "@/lib/companion";
import { computerSends } from "@/lib/connected";
import { dataSource, supabaseConfig, type HistoryResult } from "@/lib/data";
import { liveRecapFromSummary, type LiveSetup } from "@/lib/live";
import { ACCESS_COOKIE, liveSetup } from "@/lib/player";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "My account" };

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function MePage({ searchParams }: Props) {
  const query = await searchParams;
  const signin = typeof query.signin === "string" ? query.signin : undefined;
  // The session's pages are sent `private, no-store`.
  const config = supabaseConfig(process.env);
  if (config) {
    const token = (await cookies()).get(ACCESS_COOKIE)?.value;
    const account = await readAccount(config, token);
    if (account && token) {
      return (
        <>
          <SignedInPanel
            account={account}
            justSignedIn={signin === "ok"}
            site={companionSite(config)}
            connected={await computerSends(config, token)}
          />
          <MyMatches />
        </>
      );
    }
    // No session, so no matches are read and nothing is polled.
    return (
      <>
        <div className="page-head" data-testid="signed-out">
          <h1>My account</h1>
          <SignInFailure word={signin} />
          <p>Sign in to see your characters and matches and manage your account.</p>
          <SignInButton />
        </div>
        <LiveMatches setup={{ kind: "off", reason: "signed-out" }} initial={[]} />
      </>
    );
  }
  const demo = await dataSource().getHistory();
  return (
    <>
      <SignInFailure word={signin} />
      <Matches result={demo} live={{ kind: "off", reason: "demo" }} />
    </>
  );
}

/** A signed-in player's matches, under their account; the account stays if they cannot be read. */
async function MyMatches() {
  let result: HistoryResult;
  let live: LiveSetup;
  try {
    [result, live] = await Promise.all([dataSource().getHistory(), liveSetup()]);
  } catch {
    return (
      <section className="panel" data-testid="matches-unavailable">
        <h2>My matches</h2>
        <p>Your matches could not be read. Reload in a minute.</p>
      </section>
    );
  }
  return <Matches result={result} live={live} heading="h2" />;
}

/**
 * The history and the live list, which starts from the rendered recaps, so a
 * final a poll finds replaces its provisional row in place.
 */
function Matches({ result, live, heading }: { result: HistoryResult; live: LiveSetup; heading?: "h2" }) {
  if (result.kind !== "ok") return null;
  const initial = result.history.matches.map((m) => liveRecapFromSummary(m, result.shareIds?.[m.match_id]));
  return (
    <HistoryView history={result.history} heading={heading} live={<LiveMatches setup={live} initial={initial} />} />
  );
}
