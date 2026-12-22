import { CopyButton } from "@/components/character/CopyButton";
import { visible, visibleLines } from "@/lib/safetext";
import { withChanges, type SimChange } from "@/lib/simcsets";

/** What to change and why, as one ready-to-paste file for SimulationCraft. */
export function SimcChanges({ profile, changes }: { profile: string; changes: SimChange[] }) {
  if (!changes.length) return null;
  const text = withChanges(profile, changes);
  return (
    <section className="panel" aria-labelledby="changes-title" data-testid="simc-changes">
      <h2 id="changes-title">What to change, and why</h2>
      <p className="small">
        One run compares each of these with what you have. The simulator lists each name with its damage; keep what
        comes out ahead.
      </p>
      <ol className="ready-next">
        {changes.map((c) => (
          <li key={c.name} data-testid="simc-change">
            <strong>{visible(c.what)}</strong> <span className="small muted">{visible(c.why)}</span>
          </li>
        ))}
      </ol>
      <div className="share-row">
        <CopyButton text={text} label="Copy the profile with all of these" testId="simc-changes-copy" allowNewlines />
      </div>
      <details>
        <summary>The lines added</summary>
        <pre className="simc-text" tabIndex={0} data-testid="simc-changes-text">
          {visibleLines(text.slice(profile.length).trim())}
        </pre>
      </details>
      <p className="small muted">
        These are standard SimulationCraft profileset lines; simc-forever may not support them yet. Gear comes from
        your gear upgrades for your bracket, scored by stat weights, so a simulation is the check on it.
      </p>
    </section>
  );
}
