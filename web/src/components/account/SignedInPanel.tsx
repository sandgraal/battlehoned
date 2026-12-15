import { AccountControls } from "@/components/account/AccountControls";
import { SignOutButton } from "@/components/account/SignOutButton";
import type { Account } from "@/lib/account";

/** `/me` with a valid session. The player's own characters only. */
export function SignedInPanel({ account, justSignedIn }: { account: Account; justSignedIn: boolean }) {
  const { characters } = account;
  return (
    <>
      <div className="page-head" data-testid="signed-in">
        <h1>My account</h1>
        <p role="status">
          {justSignedIn ? "Signed in with Battle.net." : "You are signed in with Battle.net."} Match history is not
          shown to a signed-in player yet.
        </p>
        <SignOutButton />
      </div>
      <section className="panel">
        <h2>Characters Blizzard listed</h2>
        {characters === null ? (
          <p data-testid="characters-unavailable">Your characters could not be read. Reload in a minute.</p>
        ) : characters.length === 0 ? (
          <p data-testid="characters-none">No Forever characters are on record from your Battle.net account.</p>
        ) : (
          <ul data-testid="characters">
            {characters.map((c) => (
              <li key={`${c.region}/${c.name}`}>
                {c.name} ({c.region.toUpperCase()}):{" "}
                {c.claimed ? "claimed" : "listed, not claimed until your computer syncs it"}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="panel">
        <h2>Unlink or delete</h2>
        <AccountControls />
      </section>
    </>
  );
}
