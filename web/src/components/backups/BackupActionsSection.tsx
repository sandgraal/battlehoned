import type { ProfileListReport, VerifyReport } from "@/generated/reports";

import {
  RestoreForm,
  TakeBackup,
  UndoLast,
  type SnapshotChoice,
} from "./BackupActions";
import { CommandLineOnly, ProfileList, VerifyStatus } from "./Status";

/** What the Backups page can do (M27-20): every change is a plan or a command, never a write from the site. */
export function BackupActionsSection({
  snapshots,
  last,
  verify,
  profiles,
  commandOnly,
}: {
  snapshots: SnapshotChoice[];
  last: { id: string; label: string; state: string } | null;
  verify: { body: VerifyReport; syncedAt: string | null } | null;
  profiles: ProfileListReport | null;
  commandOnly: { command: string; why: string }[];
}) {
  return (
    <div data-testid="backup-actions">
      <TakeBackup />
      <RestoreForm snapshots={snapshots} />
      <UndoLast last={last} />
      <VerifyStatus
        verify={verify?.body ?? null}
        syncedAt={verify?.syncedAt ?? null}
      />
      <ProfileList list={profiles} />
      <CommandLineOnly items={commandOnly} />
    </div>
  );
}
