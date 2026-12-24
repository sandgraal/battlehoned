"use client";

import { useState } from "react";

/** Remove one computer, behind a second press. */
export function RemoveDevice({ id, label }: { id: string; label: string }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setFailed(null);
    try {
      const res = await fetch("/sync/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      // 404: already gone, so the reload shows it.
      if (res.ok || res.status === 404) {
        window.location.reload();
        return;
      }
      setFailed(
        res.status === 401
          ? "You are signed out, so nothing was removed. Reload this page, and sign in again if it asks."
          : "That did not work, so nothing was removed. Try again in a minute.",
      );
    } catch {
      setFailed("That did not work. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <div>
      {asking ? (
        <p className="account-actions">
          <button type="button" className="button" disabled={busy} onClick={() => void remove()}>
            Yes, remove it
          </button>
          <button
            type="button"
            className="button button-ghost"
            disabled={busy}
            onClick={() => {
              setAsking(false);
            }}
          >
            Keep it
          </button>
        </p>
      ) : (
        <button
          type="button"
          className="button button-ghost"
          aria-label={`Remove the computer ${label}`}
          onClick={() => {
            setAsking(true);
          }}
        >
          Remove
        </button>
      )}
      {failed === null ? null : <p role="alert">{failed}</p>}
    </div>
  );
}
