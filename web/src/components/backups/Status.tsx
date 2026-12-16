import { Status } from "@/components/Art";
import type { ProfileListReport, VerifyReport } from "@/generated/reports";

import { SyncSteps } from "@/components/ui/SyncSteps";
import { whenShown } from "@/lib/practice";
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
      <h2 id="verify-title">Is the store intact?</h2>
      {verify === null ? (
        <>
          <p className="muted">
            No <code>wowlab snap verify</code> result was synced yet.
          </p>
          <SyncSteps scope="reports" subject="This result" />
        </>
      ) : (
        <>
          {verify.corrupt_objects.length +
            verify.missing_objects.length +
            verify.invalid_manifests.length ===
          0 ? (
            <p data-testid="verify-ok">
              <Status kind="good" />
              Every stored object and manifest checked out:{" "}
              {verify.objects_checked} objects, {verify.manifests_checked}{" "}
              manifests.
            </p>
          ) : (
            <p className="warn" data-testid="verify-bad">
              <Status kind="problem" />
              Problems: {verify.corrupt_objects.length} damaged objects,{" "}
              {verify.missing_objects.length} missing objects,{" "}
              {verify.invalid_manifests.length} unreadable manifests. Run{" "}
              <code>wowlab snap verify</code> on your computer for the detail.
            </p>
          )}
          {syncedAt ? (
            <p className="small muted">As of {whenShown(syncedAt)}.</p>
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
        <>
          <p className="muted">No profile list was synced yet.</p>
          <SyncSteps scope="reports" subject="This list" />
        </>
      ) : list.profiles.length === 0 ? (
        <p className="muted">
          No profiles saved. <code>wowlab profile save</code> keeps one.
        </p>
      ) : (
        <ul>
          {list.profiles.map((p) => (
            <li
              key={`${p.name}\u0000${p.snapshot_id}`}
              data-testid="profile-item"
            >
              <strong>{visible(p.name)}</strong>{" "}
              <span className="small muted">
                {visible(p.presets.join(", ") || "subtrees")} · {p.files} files
                · {whenShown(p.created_at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** What stays on the command line, and why (`cli.json`'s own words). */
export function CommandLineOnly({
  items,
}: {
  items: { command: string; why: string }[];
}) {
  return (
    <section
      className="panel"
      aria-labelledby="cli-only-title"
      data-testid="cli-only"
    >
      <h2 id="cli-only-title">Command line only</h2>
      <ul>
        {items.map((c) => (
          <li key={c.command} data-testid="cli-only-item">
            <code>wowlab {c.command}</code>{" "}
            <span className="small muted">{c.why}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
