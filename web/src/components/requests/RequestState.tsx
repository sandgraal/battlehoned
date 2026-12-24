import { OPT_IN_WORDS, REASON_WORDS, resultLines, WAITING_WORDS } from "@/lib/requests";

import type { Progress } from "./useReadRequest";

/**
 * Where a read request is, in words, and its private result as plain text.
 * The result is the player's own redacted data, shown line by line in a
 * `<pre>`: never as markup, a link or something to copy and run.
 */
export function RequestState({ progress, retry }: { progress: Progress; retry?: (id: string) => void }) {
  switch (progress.phase) {
    case "idle":
      return null;
    case "sending":
      return <p role="status" data-testid="request-sending">Sending the request…</p>;
    case "refused-to-queue":
      return <p role="alert" data-testid="request-not-queued">{progress.words}</p>;
    case "waiting":
      return (
        <div role="status" aria-live="polite" data-testid="request-waiting">
          <p>{WAITING_WORDS}</p>
          <p className="small muted">{OPT_IN_WORDS}</p>
        </div>
      );
    case "signed-out":
      return <p role="alert" data-testid="request-signed-out">You are signed out. Reload this page, and sign in again if it asks.</p>;
    case "gave-up":
      return (
        <div role="alert" data-testid="request-gave-up">
          <p>This page stopped checking after 30 minutes. Your request is still queued for up to 24 hours.</p>
          {retry ? (
            <button type="button" className="button button-ghost" data-testid="request-retry" onClick={() => { retry(progress.id); }}>
              Check again
            </button>
          ) : null}
        </div>
      );
    case "lost":
      return <p role="alert" data-testid="request-lost">This request is gone. Ask again.</p>;
    case "done": {
      const v = progress.view;
      if (v.status === "refused") return <p role="alert" data-testid="request-refused">{REASON_WORDS[v.reason]}</p>;
      if (v.status === "expired") {
        return <p role="alert" data-testid="request-expired">Your PC did not answer within 24 hours, so the request expired. Ask again.</p>;
      }
      if (v.status === "answered") return <ResultText result={v.result} />;
      return null;
    }
  }
}

/** A report as text lines. Private: only the signed-in player's own request returns it. */
export function ResultText({ result }: { result: Record<string, unknown> }) {
  return (
    <pre className="request-result" data-testid="request-result" tabIndex={0} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: "32rem", overflow: "auto" }}>
      {resultLines(result).join("\n")}
    </pre>
  );
}

/** The note every page with a request carries. */
export function OptInNote() {
  return (
    <p className="small muted" data-testid="request-opt-in">
      {OPT_IN_WORDS}
    </p>
  );
}
