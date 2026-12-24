"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The setup steps of a player whose computer is already connected (M31-16):
 * closed until asked for. A link to `#setup` opens them.
 */
export function SetupFold({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const show = () => {
      if (!box.current) return;
      box.current.open = true;
      box.current.scrollIntoView();
    };
    const fromHash = () => {
      if (window.location.hash === "#setup") show();
    };
    // A link on this page: Next moves there with pushState, which fires no
    // hashchange, so the click itself opens the section.
    const fromClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest('a[href$="#setup"]')) show();
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    document.addEventListener("click", fromClick);
    return () => {
      window.removeEventListener("hashchange", fromHash);
      document.removeEventListener("click", fromClick);
    };
  }, []);
  return (
    <details ref={box} className="panel" id="setup" data-testid="setup-fold">
      <summary>Set up another computer</summary>
      {children}
    </details>
  );
}
