import Link from "next/link";
import type { ReactNode } from "react";

import { classBackdrop } from "@/lib/scenery";

import { classStyle } from "./Banner";

/** The frame of a character's own page: the way back, the title, and the privacy line. */
export function SubPage({
  id,
  title,
  name = null,
  classToken = null,
  testId,
  children,
}: {
  id: string;
  title: string;
  name?: string | null;
  classToken?: string | null;
  testId: string;
  children: ReactNode;
}) {
  const art = classBackdrop(classToken);
  return (
    <div className="char-page sub-page" style={classStyle(classToken)} data-testid={testId}>
      <p className="private-note" data-testid="private-note">
        <span aria-hidden="true">🔒</span> Only you see this page.
      </p>
      <header
        className={art ? "sub-head sub-head-art" : "sub-head"}
        style={art ? { backgroundImage: `url(${art})` } : undefined}
      >
        <p className="small">
          <Link href={`/c/${id}`}>← Back to the character</Link>
        </p>
        <h1>
          {title}
          {name ? <span className="muted">: {name}</span> : null}
        </h1>
      </header>
      {children}
    </div>
  );
}
