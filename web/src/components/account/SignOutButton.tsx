"use client";

import { useState } from "react";

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/auth/signout", { method: "POST" });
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
    <p>
      <button
        type="button"
        className="button button-ghost"
        data-testid="signout"
        disabled={busy}
        onClick={() => void signOut()}
      >
        Sign out
      </button>
      {failed ? <span role="alert"> Signing out did not work. Try again in a minute.</span> : null}
    </p>
  );
}
