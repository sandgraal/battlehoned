import Link from "next/link";

/** What "Last sent" means, with where to see that syncing works. */
export function SentWords() {
  return (
    <p className="small muted" data-testid="sent-how">
      &quot;Last sent&quot; is when your computer last sent that report. A report that has not changed is not sent
      again, so an older date does not mean syncing stopped.{" "}
      <Link href="/sync#devices">Your computers</Link> shows when each one last sent anything.
    </p>
  );
}

/** The same, for a page with no "How this works" of its own to hold it. */
export function SentHow() {
  return (
    <details className="explain">
      <summary>How this works</summary>
      <SentWords />
    </details>
  );
}
