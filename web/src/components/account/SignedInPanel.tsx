import Link from "next/link";

import { AccountControls } from "@/components/account/AccountControls";
import { LoginCode } from "@/components/account/LoginCode";
import { SetupFold } from "@/components/account/SetupFold";
import { SignOutButton } from "@/components/account/SignOutButton";
import type { Account } from "@/lib/account";
import type { CompanionSite } from "@/lib/companion";

/** `/me` with a valid session. The player's own characters only. */
export function SignedInPanel({
  account,
  justSignedIn,
  site,
  connected = false,
}: {
  account: Account;
  justSignedIn: boolean;
  /** Null when this deployment's settings are ones `battlehoned` refuses. */
  site: CompanionSite | null;
  /** A connected computer of theirs has sent something: the setup steps are folded away. */
  connected?: boolean;
}) {
  const { characters } = account;
  return (
    <>
      <div className="page-head" data-testid="signed-in">
        <h1>My account</h1>
        <p role="status">
          {justSignedIn ? "Signed in with Battle.net." : "You are signed in with Battle.net."}
        </p>
        <SignOutButton />
      </div>
      <section className="panel">
        <h2>Characters Blizzard listed</h2>
        <p>
          <Link href="/characters">See them on My characters</Link>
        </p>
        {characters === null ? (
          <p data-testid="characters-unavailable">Your characters could not be read. Reload in a minute.</p>
        ) : characters.length === 0 ? (
          <p data-testid="characters-none">No Forever characters are on record from your Battle.net account.</p>
        ) : (
          <ul data-testid="characters">
            {characters.map((c) => (
              <li key={`${c.region}/${c.name}`}>
                {c.name} ({c.region.toUpperCase()}):{" "}
                {c.claimed ? "synced from your computer" : "listed by Blizzard"}
              </li>
            ))}
          </ul>
        )}
      </section>
      {connected ? (
        <SetupFold>
          <LoginCode site={site} />
        </SetupFold>
      ) : (
        <section className="panel" id="setup">
          <h2>Set up your computer</h2>
          <LoginCode site={site} />
        </section>
      )}
      <section className="panel">
        <h2>Unlink or delete</h2>
        <AccountControls />
      </section>
    </>
  );
}
