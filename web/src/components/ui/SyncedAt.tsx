import { formatDate } from "@/lib/format";

/** How fresh a synced figure is. */
export function SyncedAt({ at }: { at: string | null }) {
  return (
    <p className="synced-at" data-testid="synced-at">
      {at ? (
        <>
          Synced <time dateTime={at}>{formatDate(at)}</time>
        </>
      ) : (
        "Not synced yet"
      )}
    </p>
  );
}
