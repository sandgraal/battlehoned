"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Closed until asked for; a link to `#look-back` opens it. */
export function LookBack({ children }: { children: ReactNode }) {
  const fold = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const open = () => {
      if (window.location.hash !== "#look-back" || !fold.current) return;
      fold.current.open = true;
      fold.current.scrollIntoView();
    };
    open();
    window.addEventListener("hashchange", open);
    return () => {
      window.removeEventListener("hashchange", open);
    };
  }, []);
  return (
    <details ref={fold} id="look-back" className="fold look-back" data-testid="look-back">
      <summary>A look back: the codex, to read or print</summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}
