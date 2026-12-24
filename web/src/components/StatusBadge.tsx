import { STILL_SAVING } from "@/lib/format";
import type { RecapStatus } from "@/lib/types";

/** Said only of a match still being saved: a finished one needs no badge (M31-06, M31-12). */
export function StatusBadge({ status }: { status: RecapStatus }) {
  if (status !== "provisional") return null;
  return (
    <span className="badge badge-provisional" data-testid="status-badge" data-status={status} title={STILL_SAVING}>
      Still being saved
    </span>
  );
}
