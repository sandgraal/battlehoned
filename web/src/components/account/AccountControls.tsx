"use client";

import { useState } from "react";

type Act = "unlink" | "delete";

const LABEL: Record<Act, string> = { unlink: "Unlink Battle.net", delete: "Delete my account" };
const YES: Record<Act, string> = { unlink: "Yes, unlink Battle.net", delete: "Yes, delete my account" };

/**
 * Unlink or delete, each behind a second press. Both remove the account and
 * everything keyed to it (see `handleDeleteAccount`).
 */
export function AccountControls() {
  const [asking, setAsking] = useState<Act | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  async function confirm(act: Act) {
    setBusy(true);
    setFailed(null);
    try {
      const res = await fetch(`/api/account/${act}`, { method: "POST" });
      if (res.ok) {
        window.location.assign("/me");
        return;
      }
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setFailed(
        res.status === 401
          ? "You are signed out, so nothing was removed. Reload this page, and sign in again if it asks."
          : body?.error === "art-kept"
            ? "We could not remove your pictures, so your account was kept. Some pictures may already be gone. Try again in a minute."
            : "That did not work, and some of your data may already be gone. Try again in a minute.",
      );
    } catch {
      setFailed("That did not work. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <div data-testid="account-controls">
      {asking === null ? (
        <p className="account-actions">
          {(["unlink", "delete"] as const).map((act) => (
            <button
              key={act}
              type="button"
              className="button button-ghost"
              data-testid={`account-${act}`}
              onClick={() => {
                setAsking(act);
              }}
            >
              {LABEL[act]}
            </button>
          ))}
        </p>
      ) : (
        <>
          <p>
            {asking === "unlink" ? "Unlinking Battle.net" : "Deleting your account"} removes your account and
            everything the site keeps for it, including synced matches and characters. It cannot be undone.
          </p>
          <p className="account-actions">
            <button
              type="button"
              className="button"
              data-testid="account-confirm"
              disabled={busy}
              onClick={() => void confirm(asking)}
            >
              {YES[asking]}
            </button>
            <button
              type="button"
              className="button button-ghost"
              data-testid="account-cancel"
              disabled={busy}
              onClick={() => {
                setAsking(null);
              }}
            >
              Keep my account
            </button>
          </p>
        </>
      )}
      {failed === null ? null : <p role="alert">{failed}</p>}
    </div>
  );
}
