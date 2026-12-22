"use client";

import { BATTLEHONED } from "@/lib/command";
import { useState } from "react";

import { LocalCommand } from "@/components/ui/LocalCommand";
import { PlanAction } from "@/components/ui/PlanAction";
import { formatNumber } from "@/lib/format";
import { keepSegment, MAX_LABEL } from "@/lib/practice-plans";
import { compareSegments, length, rate, segmentName, type SegmentsView } from "@/lib/practice-segments";

import styles from "./practice.module.css";

/** The log's segments, oldest first, as the report lists them. */
function SegmentTable({ view }: { view: SegmentsView }) {
  return (
    <div className="table-scroll">
      <table className="table practice-table" data-testid="segments-table">
        <caption className="sr-caption">Segments of the newest combat log</caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Began</th>
            <th scope="col" className="num">
              Length
            </th>
            <th scope="col" className="num">
              Casts
            </th>
            <th scope="col" className="num">
              Casts a minute
            </th>
            <th scope="col" className="num">
              Damage
            </th>
            <th scope="col" className="num">
              Damage a second
            </th>
            <th scope="col">Hit</th>
          </tr>
        </thead>
        <tbody>
          {view.segments.map((s) => (
            <tr key={s.index}>
              <td className="mono">{s.index}</td>
              <td>
                {s.day} {s.clock}
              </td>
              <td className="num mono">{length(s.seconds)}</td>
              <td className="num mono">{formatNumber(s.casts)}</td>
              <td className="num mono">{rate(s.castsPerMinute)}</td>
              <td className="num mono">{formatNumber(s.damage)}</td>
              <td className="num mono">{rate(s.dps)}</td>
              <td>{s.targets.join(", ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Picker({
  view,
  value,
  onChange,
  label,
  testId,
}: {
  view: SegmentsView;
  value: number;
  onChange: (index: number) => void;
  label: string;
  testId: string;
}) {
  return (
    <label className={styles.field}>
      {label}
      <select value={value} onChange={(e) => { onChange(Number(e.target.value)); }} data-testid={testId}>
        {view.segments.map((s) => (
          <option key={s.index} value={s.index}>
            {segmentName(s)}
          </option>
        ))}
      </select>
    </label>
  );
}

function Compare({ view }: { view: SegmentsView }) {
  const last = view.segments[view.segments.length - 1]?.index ?? 0;
  const before = view.segments[view.segments.length - 2]?.index ?? 0;
  const [baseAt, setBase] = useState(before);
  const [otherAt, setOther] = useState(last);
  const base = view.segments.find((s) => s.index === baseAt);
  const other = view.segments.find((s) => s.index === otherAt);
  if (view.segments.length < 2 || !base || !other) {
    return (
      <p className="muted" data-testid="compare-needs-two">
        Comparing needs two segments; this report lists one.
      </p>
    );
  }
  const file = view.file ? [`--file=${view.file}`] : [];
  const gap = view.gap !== null && view.gap !== 10 ? ["--gap", String(view.gap)] : [];
  return (
    <>
      <div className={styles.fields}>
        <Picker view={view} value={baseAt} onChange={setBase} label="Compare" testId="compare-base" />
        <Picker view={view} value={otherAt} onChange={setOther} label="With" testId="compare-other" />
      </div>
      <div className="table-scroll">
        <table className="table practice-table" data-testid="compare-table">
          <caption className="sr-caption">The two segments side by side</caption>
          <thead>
            <tr>
              <th scope="col">Number</th>
              <th scope="col" className="num">
                Segment {base.index}
              </th>
              <th scope="col" className="num">
                Segment {other.index}
              </th>
              <th scope="col" className="num">
                Change
              </th>
            </tr>
          </thead>
          <tbody>
            {compareSegments(base, other).map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td className="num mono">{r.base}</td>
                <td className="num mono">{r.other}</td>
                <td className="num mono">{r.change}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">
        Cooldowns, buffs, idle time and each spell&apos;s casts are not in the synced report. On your computer this
        shows them for the same two segments:
      </p>
      <LocalCommand
        label="Full comparison"
        words={[...BATTLEHONED, "log", "practice", "--segment", String(other.index), "--with", String(base.index), ...file, ...gap]}
      />
    </>
  );
}

function Keep({ view }: { view: SegmentsView }) {
  const [at, setAt] = useState(view.segments[view.segments.length - 1]?.index ?? 0);
  const [label, setLabel] = useState("");
  const asked = keepSegment(view.file, at, view.gap, label);
  return (
    <>
      <div className={styles.fields}>
        <Picker view={view} value={at} onChange={setAt} label="Segment to keep" testId="keep-segment" />
        <label className={styles.field}>
          Label (optional)
          <input value={label} maxLength={MAX_LABEL} onChange={(e) => { setLabel(e.target.value); }} data-testid="keep-label" />
        </label>
      </div>
      {asked.ok ? (
        <div data-testid="keep-action">
          <PlanAction kind="practice_save" body={asked.body} words={asked.words} label="Keep for trends" />
        </div>
      ) : (
        <p className="warn small" role="status">
          {asked.problem}
        </p>
      )}
    </>
  );
}

/** The segments, one to keep for trends, and two side by side. */
export function Segments({ view }: { view: SegmentsView }) {
  if (!view.segments.length) {
    return (
      <p className="muted" data-testid="segments-empty">
        The newest combat log holds no casts or damage of yours.
      </p>
    );
  }
  return (
    <div data-testid="segments">
      {view.file ? <p className="small muted">From {view.file}.</p> : null}
      <SegmentTable view={view} />
      {view.missing ? (
        <p className="small muted">
          {view.missing} more {view.missing === 1 ? "segment is" : "segments are"} not listed here.
        </p>
      ) : null}
      <div className={styles.block}>
        <h3>Keep a segment for trends</h3>
        <Keep view={view} />
      </div>
      <div className={styles.block}>
        <h3>Compare two segments</h3>
        <Compare view={view} />
      </div>
    </div>
  );
}
