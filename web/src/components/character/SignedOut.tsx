import Link from "next/link";

/** `/c/[id]` with Supabase configured and nobody signed in. */
export function SignedOut() {
  return (
    <div className="page-head" data-testid="signed-out">
      <h1>Character</h1>
      <p>
        A character page is private to the player who synced it. <Link href="/me">Sign in</Link> to see yours.
      </p>
    </div>
  );
}
