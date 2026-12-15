"use client";

import { useState } from "react";

import { Panel } from "@/components/ui/Panel";
import { PlanAction } from "@/components/ui/PlanAction";
import { visible } from "@/lib/safetext";
import {
  choose,
  comparePicks,
  maxRank,
  problems,
  savePlanBody,
  saveWords,
  SAVE_NAME,
  spent,
  step,
  type Group,
  type Picks,
  type SavedTalentPlan,
  type Tree,
} from "@/lib/talentplan";

import styles from "./talents.module.css";

/** A plan the page can start from or compare: the recorded ranks, a saved one, or the edit. */
interface Source {
  id: string;
  label: string;
  picks: Picks;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w) && !/^(of|the|and)$/i.test(w))
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function Grid({
  tree,
  group,
  picks,
  onChange,
}: {
  tree: Tree;
  group: Group;
  picks: Picks;
  onChange: (next: Picks) => void;
}) {
  const points = group.nodes.reduce((n, node) => n + (picks[node.id]?.rank ?? 0), 0);
  return (
    <figure className="talent-tree" data-testid="talent-tree">
      <figcaption>
        <span>{group.label}</span>
        <span className="talent-tree-spent">{points}</span>
      </figcaption>
      <ol
        className="talent-grid"
        style={{
          gridTemplateColumns: `repeat(${group.columns}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${group.rows}, auto)`,
        }}
      >
        {group.nodes.map((node) => {
          const pick = picks[node.id];
          const rank = pick?.rank ?? 0;
          const max = maxRank(node, pick?.entry ?? null);
          const state = rank === 0 ? "none" : rank >= max ? "max" : "some";
          const tip = `${node.name}: ${rank}/${max}${node.requires.length ? ` · requires ${node.requires.join(", ")}` : ""}`;
          const full = rank >= max || (tree.cap !== null && spent(picks) >= tree.cap);
          return (
            <li
              key={node.id}
              className={`talent talent-${state}`}
              style={{ gridColumn: node.col, gridRow: node.row }}
              title={tip}
              data-testid={`talent-${node.id}`}
            >
              <button
                type="button"
                className={styles.add}
                aria-label={`Add a rank to ${tip}`}
                disabled={full}
                onClick={() => { onChange(step(tree, picks, node.id, 1)); }}
              >
                <span className="talent-mark" aria-hidden="true">
                  {initials(node.name)}
                </span>
              </button>
              <span className="talent-rank" aria-hidden="true">
                {rank}/{max}
              </span>
              <span className="talent-name" aria-hidden="true">
                {node.name}
              </span>
              {node.requires.length ? <span className="talent-req" aria-hidden="true" /> : null}
              {rank > 0 ? (
                <button
                  type="button"
                  className={styles.less}
                  aria-label={`Remove a rank from ${node.name}`}
                  onClick={() => { onChange(step(tree, picks, node.id, -1)); }}
                >
                  −
                </button>
              ) : null}
              {rank > 0 && node.entries.length > 1 ? (
                <select
                  className={styles.entry}
                  aria-label={`Choice for ${node.name}`}
                  value={pick?.entry ?? ""}
                  onChange={(e) => { onChange(choose(tree, picks, node.id, Number(e.target.value))); }}
                >
                  {pick?.entry === null ? <option value="">Not chosen</option> : null}
                  {node.entries.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              ) : null}
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

function SourceSelect({
  label,
  sources,
  value,
  onChange,
  testId,
}: {
  label: string;
  sources: Source[];
  value: string;
  onChange: (id: string) => void;
  testId: string;
}) {
  return (
    <label className={styles.field}>
      {label}
      <select data-testid={testId} value={value} onChange={(e) => { onChange(e.target.value); }}>
        {sources.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Edit ranks on the character's tree, compare two plans, and save the edit as a plan. */
export function TalentPlanner({
  tree,
  recorded,
  plans,
}: {
  tree: Tree;
  recorded: Picks | null;
  plans: SavedTalentPlan[];
}) {
  const here = plans.filter((p) => p.tree === tree.id);
  const elsewhere = plans.filter((p) => p.tree !== tree.id);
  const stored: Source[] = [
    ...(recorded ? [{ id: "recorded", label: "Your character now", picks: recorded }] : []),
    ...here.map((p, i) => ({ id: `plan-${i}`, label: `Saved: ${visible(p.name)}`, picks: p.picks })),
    { id: "empty", label: "No points", picks: {} },
  ];
  const [start, setStart] = useState(recorded ? "recorded" : "empty");
  const [picks, setPicks] = useState<Picks>(recorded ?? {});
  const [name, setName] = useState("");
  const [replace, setReplace] = useState(false);
  const sources: Source[] = [...stored, { id: "edit", label: "Your edit", picks }];
  const [a, setA] = useState(stored[0]?.id ?? "empty");
  const [b, setB] = useState("edit");

  const picksFor = (id: string) => sources.find((s) => s.id === id)?.picks ?? {};
  const differences = comparePicks(tree, picksFor(a), picksFor(b));
  const found = problems(tree, picks);
  const body = savePlanBody(tree, name, picks, replace);
  const taken = plans.some((p) => p.name === name);

  function from(id: string) {
    setStart(id);
    setPicks(stored.find((s) => s.id === id)?.picks ?? {});
  }

  return (
    <>
      <Panel title="Tree">
        <div className={styles.fields}>
          <SourceSelect label="Start from" sources={stored} value={start} onChange={from} testId="talent-start" />
        </div>
        <p data-testid="talent-spent">
          <strong className="gold">{spent(picks)}</strong>
          {tree.cap !== null ? <span className="muted"> of {tree.cap}</span> : null} points spent
        </p>
        <p className="small muted">
          Press a talent to add a rank, and − to take one off. The page holds you to the maximum ranks and points the
          game&apos;s tables state. Prerequisites, gates and your level are checked when you save on your computer.
        </p>
        {found.length ? (
          <ul role="alert" data-testid="talent-problems">
            {found.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : null}
        <div className="talent-trees">
          {tree.groups.map((group) => (
            <Grid key={group.label} tree={tree} group={group} picks={picks} onChange={setPicks} />
          ))}
        </div>
      </Panel>

      <Panel title="Compare two plans">
        <div className={styles.fields}>
          <SourceSelect label="First" sources={sources} value={a} onChange={setA} testId="talent-a" />
          <SourceSelect label="Second" sources={sources} value={b} onChange={setB} testId="talent-b" />
        </div>
        {differences.length ? (
          <div className={styles.table}>
            <table className="table" data-testid="talent-differences">
              <thead>
                <tr>
                  <th scope="col">Talent</th>
                  <th scope="col">First</th>
                  <th scope="col">Second</th>
                </tr>
              </thead>
              <tbody>
                {differences.map((d) => (
                  <tr key={d.node}>
                    <th scope="row">{d.name}</th>
                    <td>{d.a}</td>
                    <td>{d.b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted" data-testid="talent-same">
            The two hold the same ranks.
          </p>
        )}
        {elsewhere.length ? (
          <p className="small muted">
            Saved on other trees, so not shown here: {elsewhere.map((p) => visible(p.name)).join(", ")}.
          </p>
        ) : null}
      </Panel>

      <Panel title="Save as a plan">
        <div className={styles.fields}>
          <label className={styles.field}>
            Name
            <input
              data-testid="talent-name"
              value={name}
              maxLength={64}
              autoComplete="off"
              onChange={(e) => { setName(e.target.value); }}
            />
          </label>
          <label>
            <input type="checkbox" checked={replace} onChange={(e) => { setReplace(e.target.checked); }} /> Replace a saved
            plan of this name
          </label>
        </div>
        {name && !SAVE_NAME.test(name) ? (
          <p role="status">A name is letters, digits, dots, dashes and underscores, starting with a letter or digit.</p>
        ) : null}
        {taken && !replace ? (
          <p role="status">You already have a plan of this name. Tick the box to replace it.</p>
        ) : null}
        {body ? (
          <PlanAction kind="talents_save" body={body} words={saveWords(body)} label="Save this plan" />
        ) : (
          <p className="muted" data-testid="talent-save-needs">
            Spend at least one point, fix anything listed above, and give the plan a name.
          </p>
        )}
        <p className="small muted">It is saved in wowlab&apos;s own folder on your computer, never in the game.</p>
      </Panel>
    </>
  );
}
