/**
 * Charts drawn as plain SVG from numbers only (M26-15), as the local page
 * draws its Practice and Economy charts: every coordinate goes through
 * `svgNum`, so nothing but a number reaches an attribute, and every text is
 * a React text node. Each chart names itself in words for a screen reader
 * (`role="img"` and a `<title>`), and its numbers are in a table beside it.
 * Colours come from CSS custom properties (practice.css), so a chart
 * follows the page's colour scheme, light or dark, and forced colours.
 */

import type { ReactNode } from "react";

import { className, classColor, formatRate } from "@/lib/format";
import type { WinRate } from "@/lib/history";
import type { MetricKind, SparkPoint } from "@/lib/practice";
import { metricShown } from "@/lib/practice";
import { visible } from "@/lib/safetext";
import { isClassToken } from "@/lib/season";
import type { ClassToken } from "@/lib/types";

/** A finite number rounded to a tenth, as an attribute; anything else is "0". */
export function svgNum(n: unknown): string {
  const v = Number(n);
  return Number.isFinite(v) ? String(Math.round(v * 10) / 10) : "0";
}

function points(list: [number, number][]): string {
  return list.map(([x, y]) => `${svgNum(x)},${svgNum(y)}`).join(" ");
}

const TREND = { width: 360, height: 130, left: 12, right: 12, top: 16, bottom: 18 };

/**
 * One number across the kept sessions: a line through those that have it, a
 * dot on each, and the goal as a dashed line. A share runs from 0 to 100%;
 * any other number from 0 to a tenth past the largest.
 */
export function TrendChart({
  id,
  title,
  kind,
  values,
  goal,
  top,
  summary,
}: {
  id: string;
  title: string;
  kind: MetricKind;
  values: (number | null)[];
  goal: number | null;
  top: number;
  summary: string;
}) {
  const k = TREND;
  const span = values.length < 2 ? 1 : values.length - 1;
  const x = (i: number) => (values.length < 2 ? k.width / 2 : k.left + (i * (k.width - k.left - k.right)) / span);
  const y = (v: number) => k.top + (1 - Math.min(1, Math.max(0, v / top))) * (k.height - k.top - k.bottom);
  const pts: [number, number][] = [];
  values.forEach((v, i) => {
    if (v !== null && Number.isFinite(v)) pts.push([x(i), y(v)]);
  });
  const titleId = `${id}-title`;
  return (
    <figure className="chart trend-chart" data-testid={`trend-${id}`}>
      <figcaption className="chart-caption">{title}</figcaption>
      <svg
        viewBox={`0 0 ${svgNum(k.width)} ${svgNum(k.height)}`}
        role="img"
        aria-labelledby={titleId}
        className="chart-svg"
      >
        <title id={titleId}>{summary}</title>
        <polyline className="chart-axis" points={points([[k.left, y(0)], [k.width - k.right, y(0)]])} />
        {goal !== null ? (
          <polyline
            className="chart-goal"
            data-testid={`trend-${id}-goal`}
            points={points([[k.left, y(goal)], [k.width - k.right, y(goal)]])}
          />
        ) : null}
        {pts.length > 1 ? <polyline className="chart-line" points={points(pts)} /> : null}
        {pts.map(([px, py], i) => (
          <circle key={i} className="chart-dot" cx={svgNum(px)} cy={svgNum(py)} r="4" />
        ))}
        <text className="chart-tick" x={svgNum(k.left)} y={svgNum(k.height - 4)}>
          0
        </text>
        <text className="chart-tick chart-tick-end" x={svgNum(k.width - k.right)} y={svgNum(k.top - 5)}>
          {metricShown(kind, top)}
        </text>
      </svg>
    </figure>
  );
}

const SPARK = { width: 160, height: 44, pad: 4 };

/**
 * An item's prices by day: the day's lowest price as a line, the highest of
 * the day's lowest prices as a fainter one, and a dot on each sudden move.
 */
export function Sparkline({ points: list, summary, testId }: { points: SparkPoint[]; summary: string; testId?: string }) {
  const k = SPARK;
  const values = list.flatMap((p) => [p.low, p.high]).filter((v): v is number => v !== null);
  if (list.length === 0 || values.length === 0) {
    return (
      <span className="muted small" data-testid={testId}>
        No prices
      </span>
    );
  }
  const first = list[0]?.day ?? 0;
  const last = list[list.length - 1]?.day ?? first;
  const span = Math.max(1, last - first);
  const hi = Math.max(...values);
  const lo = Math.min(...values);
  const range = Math.max(1, hi - lo);
  const x = (d: number) => k.pad + ((d - first) / span) * (k.width - 2 * k.pad);
  const y = (v: number) => k.pad + (1 - (v - lo) / range) * (k.height - 2 * k.pad);
  const at = (field: "low" | "high") =>
    list.filter((p) => p[field] !== null).map((p) => [x(p.day), y(p[field] ?? 0)] as [number, number]);
  return (
    <svg
      viewBox={`0 0 ${svgNum(k.width)} ${svgNum(k.height)}`}
      className="sparkline"
      role="img"
      aria-label={summary}
      data-testid={testId}
    >
      <polyline className="spark-high" points={points(at("high"))} />
      <polyline className="spark-low" points={points(at("low"))} />
      {list
        .filter((p) => p.move !== null && p.low !== null)
        .map((p) => (
          <circle
            key={p.day}
            className={p.move === "up" ? "spark-move spark-up" : "spark-move spark-down"}
            cx={svgNum(x(p.day))}
            cy={svgNum(y(p.low ?? 0))}
            r="3.5"
          />
        ))}
    </svg>
  );
}

/** Win rates as labelled bars; each bar names its rate in words. */
export function RateBars({
  id,
  title,
  rows,
  label,
  classOf,
  empty,
  children,
}: {
  id: string;
  title: string;
  rows: WinRate[];
  label?: (key: string) => string;
  classOf?: (key: string) => ClassToken | null;
  empty: string;
  children?: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="panel season-panel" data-testid={id}>
      <h3 id={id}>{title}</h3>
      {rows.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul className="rates">
          {rows.map((r) => {
            const cls = classOf ? classOf(r.key) : null;
            const name = label ? label(r.key) : visible(r.key);
            return (
              <li key={r.key}>
                <div className="rate-row">
                  <span className={cls ? classColor(cls) : undefined}>{name}</span>
                  <span className="mono">
                    {formatRate(r.rate)}{" "}
                    <span className="muted">
                      · {r.wins}–{r.losses}
                      {r.draws ? `–${r.draws}` : ""}
                    </span>
                  </span>
                </div>
                <div
                  className="bar"
                  role="img"
                  aria-label={`${name}: ${formatRate(r.rate)} won of ${r.matches} ${r.matches === 1 ? "match" : "matches"}`}
                >
                  <span style={{ width: formatRate(r.rate) }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {children}
    </section>
  );
}

export function classLabel(key: string): string {
  return isClassToken(key) ? className(key) : visible(key);
}

export function classTokenOf(key: string): ClassToken | null {
  return isClassToken(key) ? key : null;
}
