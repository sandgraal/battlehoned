/** `/c/[id]` with Supabase configured and nobody signed in (these pages read no session yet). */
export function SignedOut() {
  return (
    <div className="page-head" data-testid="signed-out">
      <h1>Character</h1>
      <p>
        A character page is private to the player who synced it, and this page does not show
        signed-in data yet. Until it does, character pages render only in the demo preview.
      </p>
    </div>
  );
}
