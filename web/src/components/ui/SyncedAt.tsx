import { formatDate } from "@/lib/format";
import { NOT_SENT_YET } from "@/lib/syncwords";

/** What `SyncedAt` takes: a report that arrived with no usable time is not "not sent". */
export function sentAt(at: string | null, arrived: boolean): string | null | undefined {
  return at ?? (arrived ? undefined : null);
}

/**
 * When a synced report was last sent (M31-15). A sync sends a report only when
 * it differs from the one sent before (or after a new login), so its time is
 * not the last sync's: `SentHow` says so. `null`: nothing has arrived.
 * `undefined`: the time is not known, so there is no line.
 */
export function SyncedAt({ at }: { at: string | null | undefined }) {
  if (at === undefined) return null;
  return (
    <p className="synced-at" data-testid="synced-at">
      {at ? (
        <>
          Last sent <time dateTime={at}>{formatDate(at)}</time>
        </>
      ) : (
        NOT_SENT_YET
      )}
    </p>
  );
}
