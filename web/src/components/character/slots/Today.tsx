import { BATTLEHONED } from "@/lib/command";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { Panel } from "@/components/ui/Panel";
import { PlanAction } from "@/components/ui/PlanAction";
import type { ReportKind } from "@/generated/reports";
import { formatDate } from "@/lib/format";
import type { PlanSetup } from "@/lib/plans";
import { planSetup } from "@/lib/player";
import { getCharacterReports, getPlayerReports, type LoadedReport } from "@/lib/reportstore";
import {
  isKeptBody,
  keptRows,
  linkForgetBody,
  linkForgetWords,
  noteClearWords,
  notePlanBody,
  noteView,
  type KeptRow,
  type NoteView,
} from "@/lib/today";

import { SaveLink, SaveNote } from "./TodayActions";

/** `char kept` joins the generated `ReportKind` with M27-03. */
const KEPT = "char kept" as ReportKind;

function When({ at }: { at: string }) {
  return <time dateTime={at}>{formatDate(at)}</time>;
}

function NoteAndLinks({ view, setup }: { view: NoteView; setup: PlanSetup }) {
  const t = view.target;
  return (
    <div data-testid="note-and-links">
      <h3 className="sub-title">Note</h3>
      {view.text ? (
        <div className="note-card" data-testid="slot-note">
          <blockquote style={{ whiteSpace: "pre-wrap" }}>{view.text}</blockquote>
          {view.savedAt ? (
            <p className="small muted">
              Saved <When at={view.savedAt} />
            </p>
          ) : null}
        </div>
      ) : (
        <p className="muted small" data-testid="slot-note">
          {view.absent ?? "No note yet."}
        </p>
      )}
      {t ? (
        <>
          {view.text ? (
            <PlanAction
              kind="note"
              body={notePlanBody(t, null)}
              words={noteClearWords(t)}
              label="Forget the note"
              setup={setup}
            />
          ) : null}
          <SaveNote target={t} draft={view.draft} setup={setup} />
        </>
      ) : null}

      <h3 className="sub-title">Saved links</h3>
      {view.links.length === 0 ? (
        <p className="muted small" data-testid="no-saved-links">
          No address saved for this character.
        </p>
      ) : (
        <ul data-testid="saved-links">
          {view.links.map((l) => (
            <li key={`${l.site} ${l.kind}`}>
              {l.url ? (
                <a href={l.url} target="_blank" rel="noopener noreferrer">
                  {l.label || l.siteName}
                </a>
              ) : (
                <span>{l.label || l.siteName}</span>
              )}{" "}
              <span className="small muted">
                {l.siteName}
                {l.savedAt ? (
                  <>
                    , saved <When at={l.savedAt} />
                  </>
                ) : null}
              </span>
              {t && linkForgetBody(t, l.site, l.kind) ? (
                <PlanAction
                  kind="link"
                  body={linkForgetBody(t, l.site, l.kind)}
                  words={linkForgetWords(t, l.site, l.kind)}
                  label={`Forget the ${l.siteName} ${l.kind}`}
                  setup={setup}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {t ? <SaveLink target={t} setup={setup} /> : null}
    </div>
  );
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
    <Panel id="kept" title="Kept only in a backup" synced={loaded.unreadable ? null : loaded.synced_at}>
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
      <Panel id="note-links" title="Note and links" synced={gear.unreadable ? null : gear.synced_at}>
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
