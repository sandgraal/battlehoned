import type { KeyIntentView } from "@/lib/intent";

/**
 * A key's cast-intent lines (M25-34): beside what the key holds, one line per
 * counted spell (a macro key shows the spells its body casts, each by name),
 * or why there is none. The lines are made by wowlab and the per-spell caveat
 * is said once on the page (`IntentNote`), with the same words in the CLI.
 */
export function IntentLines({ view }: { view: KeyIntentView }) {
  if (view.lines.length === 0) {
    return view.why ? (
      <p className="small muted" data-testid="key-intent-why">
        Casts: {view.why}
      </p>
    ) : null;
  }
  return (
    <ul className="small" data-testid="key-intent">
      {view.lines.map((l) => (
        <li key={l.name} data-state={l.state} data-testid="key-intent-line">
          {view.via === "macro" || view.lines.length > 1 ? <strong>{l.name}: </strong> : null}
          {l.text}
        </li>
      ))}
      <li className="muted">Counted per spell, not per key or macro.</li>
    </ul>
  );
}
