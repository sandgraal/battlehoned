import { dash, sentence, type SimcView, type TimelineView, type TodayView } from "@/lib/character";
import { formatDate } from "@/lib/format";

import { CopyButton } from "./CopyButton";
import { ItemIcon } from "./ItemIcon";

export function Today({ view }: { view: TodayView }) {
  return (
    <div className="today" data-testid="today">
      {view.savedAt ? (
        <p className="small muted">
          As of the last logout or /reload, <time dateTime={view.savedAt}>{formatDate(view.savedAt)}</time>
        </p>
      ) : null}
      <div className="note-card" data-testid="note">
        <p className="note-title">Your note</p>
        {view.note ? (
          <blockquote>{view.note}</blockquote>
        ) : (
          <p className="muted small">No note. Write one in the local tool; the site shows it read-only.</p>
        )}
      </div>
      <h3 className="sub-title">Professions</h3>
      {view.professions.length === 0 ? (
        <p className="muted small">{view.professionsAbsent ?? "No profession recorded."}</p>
      ) : (
        <ul className="profs">
          {view.professions.map((p) => (
            <li key={p.name}>
              <div className="prof-row">
                <span>{p.name}</span>
                <span className="mono small">
                  {dash(p.rank)}
                  <span className="muted">/{dash(p.max)}</span>
                </span>
              </div>
              <div className="bar" role="img" aria-label={`${dash(p.rank)} of ${dash(p.max)}`}>
                <span style={{ width: `${p.pct}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
      <h3 className="sub-title">Bags</h3>
      {view.bags ? (
        <p className={view.bags.nearlyFull ? "bags bags-full" : "bags"} data-testid="bags">
          {view.bags.nearlyFull ? <strong>Bags nearly full: </strong> : null}
          {dash(view.bags.free)} of {dash(view.bags.slots)} slots free {view.bags.scope}
          <span className="small muted"> · as Syndicator last saved them</span>
        </p>
      ) : (
        <p className="muted small" data-testid="bags">
          {view.bagsAbsent ? sentence(view.bagsAbsent) : "No bags recorded."}
        </p>
      )}
      {view.absent.length ? (
        <ul className="absent small muted">
          {view.absent.map((a) => (
            <li key={a}>{sentence(a)}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function Simc({ view }: { view: SimcView }) {
  return (
    <div className="simc" data-testid="simc">
      <div className="simc-bar">
        <p className="small muted">
          For simc-forever{view.recordBuild ? `; saved by game build ${view.recordBuild}` : ""}.
        </p>
        <CopyButton text={view.text} label="Copy the profile" testId="simc-copy" allowNewlines />
      </div>
      <pre className="simc-text" tabIndex={0} data-testid="simc-text">
        {view.shownText}
      </pre>
      {view.leftOut.length ? (
        <ul className="simc-left small" data-testid="simc-left-out">
          {view.leftOut.map((l) => (
            <li key={l}>Left out: {l}</li>
          ))}
        </ul>
      ) : null}
      {view.note ? (
        <details className="notes">
          <summary>About this profile</summary>
          <p className="small">{view.note}</p>
        </details>
      ) : null}
    </div>
  );
}

/** A small chart of level and item level across the saves, oldest to newest. */
function TimelineChart({ points }: { points: TimelineView["points"] }) {
  if (points.length < 2) return null;
  const w = 320;
  const h = 90;
  const pad = 8;
  const levels = points.map((p) => p.level ?? 0);
  const ilvls = points.map((p) => p.itemLevel ?? 0);
  const max = Math.max(1, ...levels, ...ilvls);
  const x = (i: number) => pad + (i * (w - 2 * pad)) / (points.length - 1);
  const y = (v: number) => h - pad - (v / max) * (h - 2 * pad);
  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg className="tl-chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Level and item level at each save">
      <path d={path(levels)} className="tl-level" />
      <path d={path(ilvls)} className="tl-ilvl" />
      {levels.map((v, i) => (
        <circle key={`l${i}`} cx={x(i)} cy={y(v)} r="3.5" className="tl-level-dot" />
      ))}
      {ilvls.map((v, i) => (
        <circle key={`i${i}`} cx={x(i)} cy={y(v)} r="3" className="tl-ilvl-dot" />
      ))}
    </svg>
  );
}

export function Timeline({ view }: { view: TimelineView }) {
  return (
    <div className="tl" data-testid="timeline">
      <div className="tl-figures">
        <div>
          <span className="tl-k">Level</span>
          <span className="tl-v">
            {view.entries.length > 1 && view.levelFrom !== view.levelTo ? <small>{view.levelFrom} → </small> : null}
            {view.levelTo ?? "?"}
          </span>
        </div>
        <div>
          <span className="tl-k">Item level</span>
          <span className="tl-v tl-v-ilvl">
            {view.entries.length > 1 && view.itemLevelFrom !== view.itemLevelTo ? <small>{view.itemLevelFrom} → </small> : null}
            {view.itemLevelTo}
          </span>
        </div>
      </div>
      <TimelineChart points={view.points} />
      {view.points.length > 1 ? (
        <p className="tl-legend small">
          <span className="key key-level">Level</span> <span className="key key-ilvl">Item level</span>
        </p>
      ) : null}
      <ol className="tl-list">
        {view.entries.map((e) => (
          <li key={e.savedAt} className="tl-entry" data-testid="timeline-entry">
            <div className="tl-when">
              <time dateTime={e.savedAt}>{formatDate(e.savedAt)}</time>
              {e.live ? <span className="badge badge-final">Latest</span> : null}
            </div>
            <p className="tl-head">
              Level {e.level ?? "?"}
              {e.levelGain ? <span className="gain"> +{e.levelGain}</span> : null} · item level {e.itemLevel}
            </p>
            {e.first ? (
              <p className="small muted">The oldest save wowlab has.</p>
            ) : e.changes.length === 0 ? (
              <p className="small muted">Nothing changed in level, gear, professions or talents.</p>
            ) : (
              <ul className="tl-changes">
                {e.changes.map((c, i) => (
                  <li key={`${c.kind}-${i}`} className={`tl-change tl-${c.kind}`}>
                    {c.kind === "gear" ? <ItemIcon icon={c.icon} size={22} /> : <span className="tl-glyph" aria-hidden="true" />}
                    <span>{c.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
