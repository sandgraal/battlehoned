import { formatDate } from "@/lib/format";

/**
 * When a synced report was last sent (M31-15). A sync sends a report only when
 * it differs from the one sent before (or after a new login), so its time is
 * not the last sync's: `SentHow` says so.
 */
export function SyncedAt({ at }: { at: string | null }) {
  return (
    <p className="synced-at" data-testid="synced-at">
      {at ? (
        <>
          Last sent <time dateTime={at}>{formatDate(at)}</time>
        </>
      ) : (
        "Not synced yet"
      )}
    </p>
  );
}
