import { BATTLEHONED } from "@/lib/command";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { Panel } from "@/components/ui/Panel";
import { sentAt } from "@/components/ui/SyncedAt";
import type { ReportKind } from "@/generated/reports";
import { formatDate } from "@/lib/format";
import { planSetup } from "@/lib/player";
import { getCharacterReports, getPlayerReports, type LoadedReport } from "@/lib/reportstore";
import { isKeptBody, keptRows, noteView, type KeptRow } from "@/lib/today";

import { NoteAndLinks } from "./TodayActions";

/** `char kept` joins the generated `ReportKind` with M27-03. */
const KEPT = "char kept" as ReportKind;

function When({ at }: { at: string }) {
  return <time dateTime={at}>{formatDate(at)}</time>;
}

function Kept({ rows }: { rows: KeptRow[] }) {
  if (rows.length === 0) {
    return (
      <p className="muted small" data-testid="kept-none">
        No character is kept only in a backup.
      </p>
    );
  }
  return (
    <ul data-testid="kept-characters">
      {rows.map((r) => (
        <li key={r.key}>
          <strong>{r.name}</strong>{" "}
          <span className="small">
            {[r.level !== null ? `level ${r.level}` : null, r.className].filter(Boolean).join(" ")}
          </span>
          <div className="small muted">
            {r.savedAt ? (
              <>
                Last saved by the game <When at={r.savedAt} />.{" "}
              </>
            ) : null}
            {r.backedUpAt ? (
              <>
                Newest backup <When at={r.backedUpAt} />
                {r.snapshots !== null ? ` (in ${r.snapshots})` : ""}.{" "}
              </>
            ) : null}
            {r.folderPresent
              ? "Its folder is still in the game folder, without a record."
              : "Its folder is no longer in the game folder."}
            {r.error ? ` Not read: ${r.error}` : ""}
          </div>
        </li>
      ))}
    </ul>
  );
}

function KeptPanel({ loaded }: { loaded: LoadedReport<unknown> }) {
  return (
    <Panel id="kept" title="Kept only in a backup" synced={sentAt(loaded.synced_at, loaded.unreadable)}>
      {loaded.report ? (
        <Kept rows={keptRows(loaded.report)} />
      ) : (
        <EmptyReport
          words={[...BATTLEHONED, "char", "kept"]}
          label="List characters kept only in backups"
          unreadable={loaded.unreadable}
        />
      )}
    </Panel>
  );
}

/** The note and saved links (from `char gear`) and the characters only a backup still holds. */
export async function TodaySlot({ characterId }: { characterId: string }) {
  const [own, player] = await Promise.all([
    getCharacterReports(characterId, ["char gear"]),
    getPlayerReports([KEPT], { checks: { [KEPT]: isKeptBody } }),
  ]);
  if (own.kind !== "ok" || player.kind !== "ok") return null;
  const gear = own.reports["char gear"];
  const kept = player.reports[KEPT];
  return (
    <>
      <Panel id="note-links" title="Note and links" synced={sentAt(gear.synced_at, gear.unreadable)}>
        {gear.report ? (
          <NoteAndLinks view={noteView(gear.report)} setup={await planSetup()} />
        ) : (
          <EmptyReport
            words={[...BATTLEHONED, "char", "gear"]}
            label="Show this character's gear, note and links"
            unreadable={gear.unreadable}
          />
        )}
      </Panel>
      <KeptPanel loaded={kept} />
    </>
  );
}
