import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Said where a page needs the companion or the lab-addon: one sentence on
 * what setting up adds, and one button to do it. Where setup lives is the
 * "Set up your computer" panel on `/me`.
 */
export function SetupNote({ adds }: { adds: ReactNode }) {
  return (
    <div className="setup-note" data-testid="setup-note">
      <p>{adds}</p>
      <p>
        <Link className="button" href="/me#setup" data-testid="setup-button">
          Set up your computer
        </Link>
      </p>
    </div>
  );
}
