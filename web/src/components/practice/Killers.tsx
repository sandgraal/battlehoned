import Link from "next/link";

import { classColor, formatDuration } from "@/lib/format";
import { answerWords, type Answer } from "@/lib/keyspells";
import type { KillerGroup } from "@/lib/killers";

/** "What killed you" with advice for each kind of enemy. */
export function Killers({ id, groups, answers }: { id: string; groups: KillerGroup[]; answers: Answer[] }) {
  if (!groups.length) {
    return <p className="muted">No death in a finished battleground is synced yet.</p>;
  }
  return (
    <div data-testid="killers">
      <div className="table-scroll">
        <table className="table practice-table">
          <caption className="sr-caption">Deaths in synced battlegrounds by kind of enemy</caption>
          <thead>
            <tr>
              <th scope="col">Enemy</th>
              <th scope="col" className="num">
                Deaths
              </th>
              <th scope="col">Killing blows</th>
              <th scope="col">What to try</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.label} data-testid="killer-group">
                <th scope="row" className={g.class ? classColor(g.class) : undefined}>
                  {g.label}
                </th>
                <td className="num mono">{g.deaths}</td>
                <td>
                  {g.abilities
                    .slice(0, 3)
                    .map((a) => `${a.name} ×${a.count}`)
                    .join(", ")}
                  <span className="small muted">, typically {formatDuration(g.medianAt)} in</span>
                </td>
                <td>{g.advice}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {answers.length ? (
        <p data-testid="killer-answers">
          Your interrupts and defensives: {answers.map((a) => `${a.name} (${answerWords(a)})`).join(", ")}.{" "}
          <Link href={`/c/${id}/keybinds#answers`}>Fix their keys</Link>
        </p>
      ) : null}
      <p className="small muted">
        The counts are your synced battlegrounds. &ldquo;What to try&rdquo; is this site&apos;s general advice, not
        worked out from your matches. A recap does not carry a creature&apos;s type.
      </p>
    </div>
  );
}
