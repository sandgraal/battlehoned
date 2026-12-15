import { svgNum } from "@/components/practice/Charts";
import { money, type SparkPoint } from "@/lib/practice";

const K = { width: 360, height: 130, left: 12, right: 12, top: 16, bottom: 18 };

/** One item's days, large: the low and high lines, a dot on each sudden move. */
export function PriceChart({
  points,
  summary,
  dates,
}: {
  points: SparkPoint[];
  summary: string;
  /** The first and last day shown, as words. */
  dates: [string, string];
}) {
  const values = points.flatMap((p) => [p.low, p.high]).filter((v): v is number => v !== null);
  if (values.length === 0) return <p className="muted">No prices recorded for these days.</p>;
  const first = points[0]?.day ?? 0;
  const span = Math.max(1, (points[points.length - 1]?.day ?? first) - first);
  const top = Math.max(...values);
  const bottom = Math.min(...values);
  const range = Math.max(1, top - bottom);
  const x = (day: number) => K.left + ((day - first) / span) * (K.width - K.left - K.right);
  const y = (v: number) => K.top + (1 - (v - bottom) / range) * (K.height - K.top - K.bottom);
  const line = (field: "low" | "high") =>
    points
      .filter((p) => p[field] !== null)
      .map((p) => `${svgNum(x(p.day))},${svgNum(y(p[field] ?? 0))}`)
      .join(" ");
  const axis = K.height - K.bottom;
  return (
    <svg
      viewBox={`0 0 ${svgNum(K.width)} ${svgNum(K.height)}`}
      className="chart-svg"
      role="img"
      aria-label={summary}
      data-testid="item-chart"
    >
      <polyline className="chart-axis" points={`${K.left},${axis} ${K.width - K.right},${axis}`} />
      <polyline className="spark-high" points={line("high")} />
      <polyline className="spark-low" points={line("low")} />
      {points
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
      <text className="chart-tick" x={K.left} y="10">
        highest {money(top)}
      </text>
      <text className="chart-tick chart-tick-end" x={K.width - K.right} y="10">
        lowest {money(bottom)}
      </text>
      <text className="chart-tick" x={K.left} y={K.height - 4}>
        {dates[0]}
      </text>
      <text className="chart-tick chart-tick-end" x={K.width - K.right} y={K.height - 4}>
        {dates[1]}
      </text>
    </svg>
  );
}
