"use client";

import { useState } from "react";

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut(anyway: boolean) {
    setBusy(true);
    try {
      const res = await fetch(`/api/auth/signout${anyway ? "?anyway=1" : ""}`, { method: "POST" });
      if (res.ok) {
        window.location.assign("/me");
        return;
      }
    } catch {
      // Said below.
    }
    setFailed(true);
    setBusy(false);
  }

  return (
    <>
      <p>
        <button
          type="button"
          className="button button-ghost"
          data-testid="signout"
          disabled={busy}
          onClick={() => void signOut(false)}
        >
          Sign out
        </button>
      </p>
      {failed ? <SignOutFailed busy={busy} onAnyway={() => void signOut(true)} /> : null}
    </>
  );
}

/** The session could not be ended: say so, and offer to forget it here. */
export function SignOutFailed({ busy, onAnyway }: { busy: boolean; onAnyway: () => void }) {
  return (
    <div role="alert" data-testid="signout-failed">
      <p>
        Signing out did not work, so you are still signed in. Try again in a minute. You can also remove the sign-in
        from this browser now. The site could not end it elsewhere: it ends by itself within 30 days.
      </p>
      <p>
        <button
          type="button"
          className="button button-ghost"
          data-testid="signout-anyway"
          disabled={busy}
          onClick={onAnyway}
        >
          Remove from this browser anyway
        </button>
      </p>
    </div>
  );
}
