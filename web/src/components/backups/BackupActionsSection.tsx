import type { ProfileListReport, VerifyReport } from "@/generated/reports";

import {
  RestoreForm,
  TakeBackup,
  UndoLast,
  type SnapshotChoice,
} from "./BackupActions";
import { CommandLineOnly, ProfileList, VerifyStatus } from "./Status";

type Verify = { body: VerifyReport; syncedAt: string | null } | null;

/** The two things done most, at the top: a backup now, and the last change taken back. */
export function BackupNow({
  last,
  undone = null,
  newer = null,
}: {
  last: { id: string; label: string; state: string } | null;
  undone?: string | null;
  newer?: string | null;
}) {
  return (
    <div className="backup-now">
      <TakeBackup />
      <UndoLast last={last} undone={undone} newer={newer} />
    </div>
  );
}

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
        <summary>Store check, saved profiles and command-line tools</summary>
        <VerifyStatus verify={verify?.body ?? null} syncedAt={verify?.syncedAt ?? null} />
        <ProfileList list={profiles} />
        <CommandLineOnly items={commandOnly} />
      </details>
    </div>
  );
}
