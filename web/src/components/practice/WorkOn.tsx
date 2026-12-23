import { PlanAction } from "@/components/ui/PlanAction";
import { creatures } from "@/lib/enemies";
import { formatNumber } from "@/lib/format";
import type { TrendsView } from "@/lib/practice";
import { setGoal, type GoalMetric } from "@/lib/practice-plans";
import { length, rate, type SegmentsView } from "@/lib/practice-segments";

/** Goals the newest session missed, and a goal to offer for each charted number without one. */
function nextGoals(view: TrendsView, metrics: GoalMetric[]) {
  const missed = view.goals.filter((g) => g.latest === false);
  const offers = view.charts.flatMap((c) => {
    if (c.goal !== null) return [];
    const metric = metrics.find((m) => m.spell !== "needed" && c.key.startsWith(`${m.metric}--`));
    const known = c.values.filter((v): v is number => v !== null);
    if (!metric || known.length < 2) return [];
    const best = c.direction === "at_most" ? Math.min(...known) : Math.max(...known);
    const target = String(Math.round((metric.kind === "share" ? best * 100 : best) * 10) / 10);
    const asked = setGoal(metric, target, "");
    const at = c.values.indexOf(best);
    return asked.ok ? [{ key: c.key, title: c.title, shown: c.shown[at] ?? target, asked }] : [];
  });
  return { missed, offers };
}

/**
 * The numbers to work on next (M28-06): goals the newest session missed, and
 * for a number with no goal yet, the player's own best kept session as one to
 * set. Nothing is a figure battlehoned chose.
 */
export function NextGoals({ view, metrics }: { view: TrendsView; metrics: GoalMetric[] }) {
  const { missed, offers } = nextGoals(view, metrics);
  if (!missed.length && !offers.length) return null;
  return (
    <section className="panel" aria-labelledby="next-title" data-testid="next-goals">
      <h2 id="next-title">Work on next</h2>
      {missed.length ? (
        <ul>
          {missed.map((g) => (
            <li key={g.words}>Missed last session: {g.latestWords ?? g.words}</li>
          ))}
        </ul>
      ) : null}
      {offers.map((o) => (
        <div key={o.key} data-testid="goal-offer">
          <p>
            {o.title}: your best kept session is {o.shown}. Make that the goal.
          </p>
          <PlanAction kind="practice_goal" body={o.asked.body} words={o.asked.words} label={`Set the goal: ${o.title}`} />
        </div>
      ))}
    </section>
  );
}

/** Segments of the newest log by the one name each lists, the slowest first: whole-segment figures. */
export function Creatures({ view }: { view: SegmentsView }) {
  const { rows, mixed } = creatures(view);
  return (
    <div data-testid="creatures">
      {rows.length ? (
        <div className="table-scroll">
          <table className="table practice-table">
            <caption className="sr-caption">Whole segments by the one target each lists, lowest damage a second first</caption>
            <thead>
              <tr>
                <th scope="col">Target listed</th>
                <th scope="col" className="num">
                  Segments
                </th>
                <th scope="col" className="num">
                  Time
                </th>
                <th scope="col" className="num">
                  Segment damage
                </th>
                <th scope="col" className="num">
                  Segment damage a second
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.name}>
                  <th scope="row">{c.name}</th>
                  <td className="num mono">{c.segments}</td>
                  <td className="num mono">{length(c.seconds)}</td>
                  <td className="num mono">{formatNumber(c.damage)}</td>
                  <td className="num mono">{rate(c.dps)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">The newest log has no segment that lists a single target.</p>
      )}
      <p className="small muted">
        The damage is everything you did in those segments, not only to the target listed: other players you hit are
        counted and not named here.{" "}
        {mixed ? `${mixed} ${mixed === 1 ? "segment" : "segments"} listing several targets ${mixed === 1 ? "is" : "are"} left out. ` : ""}
        From your newest combat log only. Boss fights, and what killed you outside battlegrounds, are not sent to
        this site yet.
      </p>
    </div>
  );
}
