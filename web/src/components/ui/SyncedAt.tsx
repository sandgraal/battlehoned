import { formatDate } from "@/lib/format";

/**
 * When a synced report last changed (M31-15). A sync sends a report only when
 * it differs from the one sent before, so its time is not the last sync's.
 */
export function SyncedAt({ at }: { at: string | null }) {
  return (
    <p className="synced-at" data-testid="synced-at">
      {at ? (
        <>
          Last changed <time dateTime={at}>{formatDate(at)}</time>
        </>
      ) : (
        "Not synced yet"
      )}
    </p>
  );
}
