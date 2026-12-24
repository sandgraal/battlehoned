import type { ReactNode } from "react";

/** The commands of one section, for the player who wants them: closed until asked for. */
export function InTerminal({ children }: { children: ReactNode }) {
  return (
    <details className="in-terminal" data-testid="in-terminal">
      <summary>In a terminal</summary>
      {children}
    </details>
  );
}
