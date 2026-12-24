import type { ProfileListReport, VerifyReport } from "@/generated/reports";

import { LocalCommand } from "@/components/ui/LocalCommand";
import { BATTLEHONED } from "@/lib/command";

import { RestoreForm, type SnapshotChoice } from "./BackupActions";
import { CommandLineOnly, ProfileList, VerifyStatus } from "./Status";

type Verify = { body: VerifyReport; syncedAt: string | null } | null;

/** The rest of what the Backups page can do (M27-20), folded away: every change is a plan or a command. */
export function BackupActionsSection({
  snapshots,
  verify,
  profiles,
  commandOnly,
}: {
  snapshots: SnapshotChoice[];
  verify: Verify;
  profiles: ProfileListReport | null;
  commandOnly: { command: string; why: string }[];
}) {
  return (
    <div data-testid="backup-actions">
      <details className="backup-fold" data-testid="fold-partial">
        <summary>Restore only some files</summary>
        <RestoreForm snapshots={snapshots} />
      </details>
      <details className="backup-fold" data-testid="fold-health">
        <summary>Check your backups, and your saved profiles</summary>
        <VerifyStatus verify={verify?.body ?? null} syncedAt={verify?.syncedAt ?? null} />
        <ProfileList list={profiles} />
        <CommandLineOnly items={commandOnly}>
          <p className="small muted">Check the backups again, or save a profile:</p>
          <LocalCommand words={[...BATTLEHONED, "snap", "verify"]} label="Check the backups" switcher={false} />
          <LocalCommand words={[...BATTLEHONED, "profile", "save"]} label="Save a profile" switcher={false} />
        </CommandLineOnly>
      </details>
    </div>
  );
}
