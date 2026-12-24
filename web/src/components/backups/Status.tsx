import type { ReactNode } from "react";

import { Status } from "@/components/Art";
import type { ProfileListReport, VerifyReport } from "@/generated/reports";

import { InTerminal } from "@/components/ui/InTerminal";
import { LocalTime } from "@/components/ui/LocalTime";
import { plural } from "@/lib/format";
import { visible } from "@/lib/safetext";

/** `snap verify`'s last synced answer, in words. */
export function VerifyStatus({
  verify,
  syncedAt,
}: {
  verify: VerifyReport | null;
  syncedAt: string | null;
}) {
  return (
    <section
      className="panel"
      aria-labelledby="verify-title"
      data-testid="verify-status"
    >
      <h2 id="verify-title">Are your backups intact?</h2>
      {verify === null ? (
        <p className="muted">Not checked yet. The answer shows here after the app on your computer sends it.</p>
      ) : (
        <>
          {verify.corrupt_objects.length +
            verify.missing_objects.length +
            verify.invalid_manifests.length ===
          0 ? (
            <p data-testid="verify-ok">
              <Status kind="good" />
              Yes: {plural(verify.manifests_checked, "backup")} and {plural(verify.objects_checked, "stored file")}{" "}
              checked out.
            </p>
          ) : (
            <p className="warn" data-testid="verify-bad">
              <Status kind="problem" />
              Problems: {plural(verify.corrupt_objects.length, "damaged file")},{" "}
              {plural(verify.missing_objects.length, "missing file")},{" "}
              {plural(verify.invalid_manifests.length, "unreadable backup")}. The command in &quot;In a
              terminal&quot; below says which.
            </p>
          )}
          {syncedAt ? (
            <p className="small muted">
              Answer last changed <LocalTime iso={syncedAt} />.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

/** `profile list`: the saved profiles. Putting one back is the Profiles area's action. */
export function ProfileList({ list }: { list: ProfileListReport | null }) {
  return (
    <section
      className="panel"
      aria-labelledby="profiles-title"
      data-testid="profile-list"
    >
      <h2 id="profiles-title">Saved profiles</h2>
      {list === null ? (
        <p className="muted">No saved profiles to show yet.</p>
      ) : list.profiles.length === 0 ? (
        <p className="muted">No profiles saved.</p>
      ) : (
        <ul>
          {list.profiles.map((p) => (
            <li
              key={`${p.name}\u0000${p.snapshot_id}`}
              data-testid="profile-item"
            >
              <strong>{visible(p.name)}</strong>{" "}
              <span className="small muted">
                {visible(p.presets.join(", ") || "chosen folders")} · {plural(p.files, "file")}
                · <LocalTime iso={p.created_at} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** What stays on the command line, and why (`cli.json`'s own words), with the section's other commands. */
export function CommandLineOnly({
  items,
  children,
}: {
  items: { command: string; why: string }[];
  children?: ReactNode;
}) {
  return (
    <InTerminal>
      {children}
      <section aria-labelledby="cli-only-title" data-testid="cli-only">
        <h3 id="cli-only-title">Only from a terminal</h3>
        <ul>
          {items.map((c) => (
            <li key={c.command} data-testid="cli-only-item">
              <code>battlehoned {c.command}</code>{" "}
              <span className="small muted">{c.why}</span>
            </li>
          ))}
        </ul>
      </section>
    </InTerminal>
  );
}
