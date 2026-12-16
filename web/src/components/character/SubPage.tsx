import Link from "next/link";
import type { ReactNode } from "react";

import { PageBanner, type BannerName } from "@/components/Scenery";
import { classBackdrop } from "@/lib/scenery";

import { classStyle } from "./Banner";

/** The frame of a character's own page: the way back, the title, and the privacy line. */
export function SubPage({
  id,
  title,
  name = null,
  classToken = null,
  testId,
  picture,
  children,
}: {
  id: string;
  title: string;
  name?: string | null;
  classToken?: string | null;
  testId: string;
  /** The page's own banner, shown in place of the class scene. */
  picture?: BannerName;
  children: ReactNode;
}) {
  const art = picture ? null : classBackdrop(classToken);
  return (
    <div className="char-page sub-page" style={classStyle(classToken)} data-testid={testId}>
      <p className="private-note" data-testid="private-note">
        <span aria-hidden="true">🔒</span> Only you see this page.
      </p>
      {picture ? <PageBanner name={picture} /> : null}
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
