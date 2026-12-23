"use client";

import Link from "next/link";
import { useState } from "react";

import { Panel } from "@/components/ui/Panel";
import { PlanAction } from "@/components/ui/PlanAction";
import { visible } from "@/lib/safetext";

import {
  className,
  compareLooks,
  draftLook,
  draftOf,
  draftProblems,
  raceName,
  savePlanBody,
  saveWords,
  type Draft,
  type SavedLookView,
} from "./looks";
import styles from "./looks.module.css";

function Compare({ first, second }: { first: SavedLookView; second: SavedLookView }) {
  const result = compareLooks(first, second);
  const rows: [string, string, string, boolean][] = [
    ["Race", raceName(first.raceId), raceName(second.raceId), result.sameRace],
    ["Body type", String(first.bodyType), String(second.bodyType), result.sameBodyType],
    ["Class", className(first.classId), className(second.classId), result.sameClass],
    ...result.different.map((d): [string, string, string, boolean] => [
      `Option ${d.option}`,
      d.a === null ? "not set" : String(d.a),
      d.b === null ? "not set" : String(d.b),
      false,
    ]),
  ];
  return (
    <>
      <p data-testid="looks-summary">
        Same choice on {result.same.length} option(s), different on {result.different.length}.
      </p>
      <div className={styles.table}>
        <table className="table" data-testid="looks-compare">
          <thead>
            <tr>
              <th scope="col">Setting</th>
              <th scope="col">First</th>
              <th scope="col">Second</th>
              <th scope="col">Same</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, a, b, same]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{a}</td>
                <td>{b}</td>
                <td>{same ? "yes" : "no"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** The saved looks, two of them side by side, and an edit to save as a look. */
export function LooksBook({ id, looks }: { id: string; looks: SavedLookView[] }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(looks[0] ?? null));
  const [a, setA] = useState("0");
  const [b, setB] = useState(looks.length > 1 ? "1" : "edit");

  const edited = draftLook(draft);
  const options = [
    ...looks.map((look, i) => ({ id: String(i), label: visible(look.name), look })),
    { id: "edit", label: "Your edit", look: edited },
  ];
  const lookFor = (key: string) => options.find((o) => o.id === key)?.look ?? null;
  const first = lookFor(a);
  const second = lookFor(b);
  const body = savePlanBody(draft);
  const taken = looks.some((look) => look.name === draft.name);

  const set = (part: Partial<Draft>) => { setDraft((d) => ({ ...d, ...part })); };
  const setRow = (at: number, part: Partial<Draft["rows"][number]>) => { set({ rows: draft.rows.map((r, i) => (i === at ? { ...r, ...part } : r)) }); };

  const select = (label: string, value: string, onChange: (v: string) => void, testId: string) => (
    <label className={styles.field}>
      {label}
      <select data-testid={testId} value={value} onChange={(e) => { onChange(e.target.value); }}>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
  const number = (label: string, value: string, onChange: (v: string) => void, testId?: string) => (
    <label className={styles.field}>
      {label}
      <input
        data-testid={testId}
        inputMode="numeric"
        maxLength={9}
        value={value}
        onChange={(e) => { onChange(e.target.value.trim()); }}
      />
    </label>
  );

  return (
    <>
      <Panel title="Saved looks">
        {looks.length ? (
          <ul data-testid="looks-list">
            {looks.map((look, i) => (
              <li key={`${i}-${look.name}`}>
                <strong>{visible(look.name)}</strong>
                <span className="muted">
                  {" "}
                  · {raceName(look.raceId)} · body type {look.bodyType} · class {className(look.classId)} ·{" "}
                  {look.choices.length} choice(s) · saved against {look.build}
                </span>{" "}
                <button type="button" className="button button-ghost" onClick={() => { setDraft(draftOf(look)); }}>
                  Edit {visible(look.name)}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No saved looks yet.</p>
        )}
        <p className="small muted">
          To see a look on a model, export one from your computer and <Link href={`/c/${id}#model`}>open it here</Link>.
          This page draws no character.
        </p>
      </Panel>

      <Panel title="Compare two looks">
        <div className={styles.fields}>
          {select("First", a, setA, "looks-a")}
          {select("Second", b, setB, "looks-b")}
        </div>
        {first && second ? (
          <Compare first={first} second={second} />
        ) : (
          <p className="muted">Your edit has a problem listed below, so there is nothing to compare yet.</p>
        )}
      </Panel>

      <Panel title="Edit and save a look">
        <div className={styles.fields}>
          <label className={styles.field}>
            Name
            <input
              data-testid="look-name"
              maxLength={64}
              autoComplete="off"
              value={draft.name}
              onChange={(e) => { set({ name: e.target.value }); }}
            />
          </label>
          {number("Race id", draft.raceId, (raceId) => { set({ raceId }); })}
          {number("Body type (0 or 1)", draft.bodyType, (bodyType) => { set({ bodyType }); })}
          {number("Class id (optional)", draft.classId, (classId) => { set({ classId }); })}
        </div>
        {draft.rows.map((row, i) => (
          <div className={styles.fields} key={i} data-testid="look-choice">
            {number("Option id", row.option, (option) => { setRow(i, { option }); }, `look-option-${i}`)}
            {number("Choice id", row.choice, (choice) => { setRow(i, { choice }); }, `look-value-${i}`)}
            <button
              type="button"
              className="button button-ghost"
              aria-label={`Remove choice ${i + 1}`}
              onClick={() => { set({ rows: draft.rows.filter((_, at) => at !== i) }); }}
            >
              Remove
            </button>
          </div>
        ))}
        <p>
          <button
            type="button"
            className="button button-ghost"
            onClick={() => { set({ rows: [...draft.rows, { option: "", choice: "" }] }); }}
          >
            Add a choice
          </button>
        </p>
        <label>
          <input type="checkbox" checked={draft.replace} onChange={(e) => { set({ replace: e.target.checked }); }} /> Replace
          a saved look of this name
        </label>
        {taken && !draft.replace ? (
          <p role="status">You already have a look of this name. Tick the box to replace it, or change the name.</p>
        ) : null}
        {body ? (
          <PlanAction kind="looks_save" body={body} words={saveWords(body)} label="Save this look" />
        ) : (
          <ul data-testid="look-problems">
            {draftProblems(draft).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <p className="small muted">
          The ids are the ones <code>battlehoned looks options</code> lists. Your computer checks them against the game&apos;s
          tables and saves the look in battlehoned&apos;s own folder, never in the game.
        </p>
      </Panel>
    </>
  );
}
