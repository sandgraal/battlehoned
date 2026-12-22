import type { IntentView } from "@/lib/intent";

/**
 * The one quiet line about cast intent (M25-34), once on the Keybinds page: how
 * to turn it on when it never was, or what the counts are as of and since, what
 * was lost, and what the figures are of.
 */
export function IntentNote({ view }: { view: IntentView }) {
  return (
    <p className="small muted" data-testid="intent-note" data-switch={view.switch}>
      {view.status}
      {view.limits ? <> {view.limits}</> : null}
      {view.scope ? <> {view.scope}</> : null}
    </p>
  );
}
