import Link from "next/link";

import { Panel } from "@/components/ui/Panel";
import { classAnchor, mapAnchor, matchHref, opponentAnchor, rivalKey } from "@/lib/anchors";
import type { EnemyClass } from "@/lib/enemies";
import { classColor, className, formatDuration, formatRate } from "@/lib/format";
import { classGuides, mapGuides, type Guide } from "@/lib/guides";
import type { MapPrep, Prep } from "@/lib/prep";
import { visible } from "@/lib/safetext";

function Guides({ list }: { list: Guide[] }) {
  if (!list.length) return null;
  return (
    <p className="small" data-testid="prep-guides">
      Outside guides:{" "}
      {list.map((g, i) => (
        <span key={g.href}>
          {i ? " · " : ""}
          <a href={g.href} target="_blank" rel="noopener noreferrer">
            {g.label}
          </a>
        </span>
      ))}
    </p>
  );
}

function landed(c: EnemyClass): string {
  const spells = c.spells.slice(0, 3).map((s) => `${visible(s.name)} ×${s.count}`);
  const when = c.medianDeathAt === null ? "" : ` Typically ${formatDuration(c.medianDeathAt)} into the match.`;
  return (spells.length ? ` Killing blows on you: ${spells.join(", ")}.` : "") + when;
}

function MapEntry({ id, m, open }: { id: string; m: MapPrep; open: boolean }) {
  return (
    <details open={open} data-testid="prep-map">
      <summary>
        {visible(m.map)}: won {m.wins} of {m.matches}
      </summary>
      <div id={mapAnchor(m.map)}>
        <p>
          You win {formatRate(m.wins / m.matches)} here and die {m.deaths.toFixed(1)} times a match.{" "}
          <Link href={matchHref(id, m.lastMatch)}>Your last match here</Link>
        </p>
        {m.threats.length ? (
          <>
            <h4>Watch for</h4>
            <ul>
              {m.threats.map((r) => (
                <li key={rivalKey(r)}>
                  <a href={`/c/${id}/opponents#${opponentAnchor(rivalKey(r))}`}>{visible(r.name)}</a>
                  {r.class ? <span className={classColor(r.class)}> {className(r.class)}</span> : null}: killed you{" "}
                  {r.deaths}, you killed them {r.kills}.
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {m.classes.length ? (
          <ul>
            {m.classes.map((c) => (
              <li key={c.class}>
                <a href={`#${classAnchor(c.class)}`} className={classColor(c.class)}>
                  {className(c.class)}
                </a>
                : killed you {c.deaths}.{landed(c)}
              </li>
            ))}
          </ul>
        ) : null}
        <Guides list={mapGuides(m.map)} />
      </div>
    </details>
  );
}

/** Before the next fight: the player's own record by battleground and by enemy class. */
export function PrepPanel({ id, prep, map }: { id: string; prep: Prep; map: string | null }) {
  return (
    <Panel title="Before your next fight">
      {prep.maps.length === 0 ? (
        <p className="muted" data-testid="prep-none">
          This fills in from your own finished battlegrounds, once one has synced.
        </p>
      ) : (
        <div data-testid="prep">
          <p className="small muted">
            Counted from your own matches. <Link href={`/c/${id}/opponents`}>Season and opponents</Link> ·{" "}
            <Link href={`/c/${id}/keybinds`}>Check your answers are on keys</Link> ·{" "}
            <Link href={`/c/${id}/practice`}>Set a number to beat</Link>
          </p>
          <h3>By battleground</h3>
          {prep.maps.map((m) => (
            <MapEntry key={m.map} id={id} m={m} open={m.map === map} />
          ))}
          {prep.classes.length ? <h3>By opponent</h3> : null}
          {prep.classes.map((c) => (
            <details key={c.class} data-testid="prep-class">
              <summary className={classColor(c.class)}>
                {className(c.class)}: you {c.kills}, them {c.deaths}
              </summary>
              <div id={classAnchor(c.class)}>
                <p>
                  Won {formatRate(c.rate)} of {c.matches} {c.matches === 1 ? "match" : "matches"} with one against you.
                  {landed(c)} <Link href={`/c/${id}/opponents#enemy-${c.class}`}>Rivals of this class</Link>
                </p>
                <Guides list={classGuides(c.class)} />
              </div>
            </details>
          ))}
        </div>
      )}
    </Panel>
  );
}
