import Link from "next/link";

import { enemyClassReports, findings, type Deaths, type EnemyClass, type Finding, type Rival } from "@/lib/enemies";
import { classColor, className, formatDuration, formatRate } from "@/lib/format";
import { visible } from "@/lib/safetext";
import type { MatchSummary } from "@/lib/types";

import { RivalNote } from "./RivalNote";
import { rivalKey } from "./shared";
import styles from "./matches.module.css";

function draftNote(r: Rival): string {
  const spell = r.spells[0];
  return `Killed me ${r.deaths} ${r.deaths === 1 ? "time" : "times"}, I killed them ${r.kills}.${spell ? ` Mostly ${spell.name}.` : ""}`;
}

function WorkOn({ id, list }: { id: string; list: Finding[] }) {
  return (
    <section className="panel" aria-labelledby="work-on" data-testid="work-on">
      <h2 id="work-on">What to work on</h2>
      {list.length === 0 ? (
        <p className="muted">Nothing stands out yet. It takes a few finished battlegrounds to see a pattern.</p>
      ) : (
        <ul>
          {list.map((f) => (
            <li key={f.key} data-testid="finding">
              <strong>{visible(f.title)}.</strong> {visible(f.detail)}{" "}
              {f.class ? <a href={`#enemy-${f.class}`}>See who</a> : null}
            </li>
          ))}
        </ul>
      )}
      <p className="small muted">
        To act on it: check your answer is on a key in <Link href={`/c/${id}/keybinds`}>Keybinds</Link>, and set a
        number to beat in <Link href={`/c/${id}/practice`}>Practice</Link>.
      </p>
    </section>
  );
}

function EnemyCard({ c }: { c: EnemyClass }) {
  return (
    <article id={`enemy-${c.class}`} className={`panel ${styles.enemy} ${c.trouble ? styles.trouble : ""}`} data-testid="enemy-class">
      <h3 className={classColor(c.class)}>{className(c.class)}</h3>
      <p>
        You killed <strong>{c.kills}</strong>, killed you <strong>{c.deaths}</strong>. Won {formatRate(c.rate)} of the{" "}
        {c.matches} {c.matches === 1 ? "match" : "matches"} with one on the other side.
      </p>
      {c.spells.length ? (
        <p className="small">
          Killing blows on you: {c.spells.slice(0, 3).map((s) => `${visible(s.name)} ×${s.count}`).join(", ")}.
          {c.medianDeathAt !== null ? ` Typically ${formatDuration(c.medianDeathAt)} into the match.` : ""}
        </p>
      ) : null}
      {c.rivals.slice(0, 2).map((r) => (
        <RivalNote key={rivalKey(r)} player={rivalKey(r)} draft={draftNote(r)} />
      ))}
    </article>
  );
}

/** What to work on and the record against each class. Private: it names rivals. */
export function Enemies({ id, matches, deaths }: { id: string; matches: MatchSummary[]; deaths: Deaths }) {
  const classes = enemyClassReports(matches, deaths);
  return (
    <>
      <WorkOn id={id} list={findings(matches, deaths)} />
      {classes.length ? (
        <section aria-labelledby="enemy-title" data-testid="enemies">
          <h2 id="enemy-title">Enemies by class</h2>
          <div className={styles.cards}>
            {classes.map((c) => (
              <EnemyCard key={c.class} c={c} />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
