"use client";

import { useActionState } from "react";

import type { CompareResult, CompareRow } from "@/lib/compare";
import { formatDate } from "@/lib/format";

const WORDS: Record<CompareRow["result"], string> = {
  same: "Same",
  "name-differs": "Same item, name differs",
  different: "Different",
  "synced-only": "Only in your sync",
  "blizzard-only": "Only on Blizzard",
};

export function CompareTable({ result }: { result: CompareResult }) {
  if (result.status === "error") {
    return (
      <p className="lookup-message" data-testid="compare-error">
        {result.message}
      </p>
    );
  }
  const differ = result.rows.filter((r) => r.result !== "same" && r.result !== "name-differs").length;
  const renamed = result.rows.filter((r) => r.result === "name-differs").length;
  return (
    <div data-testid="compare-result">
      <p className="small muted">
        {result.name}, from Blizzard Entertainment&apos;s profile API, fetched{" "}
        <time dateTime={result.fetchedAt}>{formatDate(result.fetchedAt)}</time>
        {result.cached ? " (kept by this site for up to a day)" : ""}. Your gear was synced{" "}
        <time dateTime={result.syncedAt}>{formatDate(result.syncedAt)}</time>.
      </p>
      <p data-testid="compare-summary">
        {differ === 0 ? "Every slot holds the same item." : `${differ} of ${result.rows.length} slots differ.`}
      </p>
      {renamed > 0 ? (
        <p className="small muted" data-testid="compare-renamed">
          Where the same item has another name, Blizzard gave nothing to tell a random suffix from a game in another
          language.
        </p>
      ) : null}
      <div style={{ overflowX: "auto" }}>
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Slot</th>
              <th scope="col">Synced from your game</th>
              <th scope="col">Blizzard</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((r) => (
              <tr key={r.slot} data-testid={`compare-${r.slot}`}>
                <th scope="row">{r.slotName}</th>
                <td>{r.synced ?? "Nothing"}</td>
                <td>{r.blizzard ?? "Nothing"}</td>
                <td>{WORDS[r.result]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The button: the server asks Blizzard only when it is pressed. */
export function BnetCompare({ action }: { action: () => Promise<CompareResult> }) {
  const [result, run, pending] = useActionState<CompareResult | null>(() => action(), null);
  return (
    <form action={run}>
      <button type="submit" className="button button-ghost" disabled={pending}>
        {pending ? "Asking Blizzard…" : "Fetch from Blizzard and compare gear"}
      </button>
      <div role="status" aria-live="polite">
        {result ? <CompareTable result={result} /> : null}
      </div>
    </form>
  );
}
