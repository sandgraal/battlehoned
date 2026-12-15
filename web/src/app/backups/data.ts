import type { ProfileListReport, VerifyReport } from "@/generated/reports";

import demoProfiles from "../../../fixtures/reports/profile-list.json";
import demoVerify from "../../../fixtures/reports/snap-verify.json";
import { isDemo } from "@/lib/characters";
import { playerRows } from "@/lib/player";

/** What the Backups actions read besides `snap list` and `doctor` (M27-20): M27-03's two kinds. */
export interface BackupExtras {
  verify: { body: VerifyReport; syncedAt: string | null } | null;
  profiles: ProfileListReport | null;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The newest row of a kind, its body checked for the fields the page reads. */
function newest(
  rows: unknown[],
  kind: string,
  fits: (b: Record<string, unknown>) => boolean,
) {
  let best: { body: Record<string, unknown>; at: number; iso: string } | null =
    null;
  for (const row of rows) {
    if (
      !isObj(row) ||
      row.kind !== kind ||
      typeof row.synced_at !== "string" ||
      !isObj(row.body)
    )
      continue;
    const at = Date.parse(row.synced_at);
    if (Number.isNaN(at) || !fits(row.body) || (best && best.at >= at))
      continue;
    best = { body: row.body, at, iso: row.synced_at };
  }
  return best;
}

export function readExtras(rows: unknown[]): BackupExtras {
  const v = newest(
    rows,
    "snap verify",
    (b) =>
      typeof b.objects_checked === "number" &&
      typeof b.manifests_checked === "number" &&
      Array.isArray(b.corrupt_objects) &&
      Array.isArray(b.missing_objects) &&
      Array.isArray(b.invalid_manifests),
  );
  const p = newest(
    rows,
    "profile list",
    (b) =>
      Array.isArray(b.profiles) &&
      b.profiles.every(
        (x) =>
          isObj(x) &&
          typeof x.name === "string" &&
          typeof x.snapshot_id === "string" &&
          Array.isArray(x.presets),
      ),
  );
  return {
    verify: v
      ? { body: v.body as unknown as VerifyReport, syncedAt: v.iso }
      : null,
    profiles: p ? (p.body as unknown as ProfileListReport) : null,
  };
}

/** The demo's rows from `fixtures/reports/`, or the signed-in player's own under row-level security. */
export async function getBackupExtras(): Promise<BackupExtras> {
  if (isDemo()) return readExtras([demoVerify, demoProfiles]);
  const got = await playerRows(["snap verify", "profile list"]);
  return got.kind === "ok"
    ? readExtras(got.rows)
    : { verify: null, profiles: null };
}
