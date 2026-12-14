import type { RecapStatus } from "@/lib/types";

export function StatusBadge({ status }: { status: RecapStatus }) {
  const provisional = status === "provisional";
  return (
    <span
      className={`badge ${provisional ? "badge-provisional" : "badge-final"}`}
      data-testid="status-badge"
      data-status={status}
      title={
        provisional
          ? "The game has not finished writing this match to disk; the figures may still change."
          : "The whole match has been read."
      }
    >
      {provisional ? "Provisional" : "Final"}
    </span>
  );
}
