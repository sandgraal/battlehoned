"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The 3D view, closed below the gear until asked for. A link to `#model`
 * (from the looks book) opens it.
 */
export function ModelFold({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const fromHash = () => {
      if (window.location.hash !== "#model" || !box.current) return;
      box.current.open = true;
      box.current.scrollIntoView();
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => {
      window.removeEventListener("hashchange", fromHash);
    };
  }, []);
  return (
    <details ref={box} id="model" className="model-fold" data-testid="model-fold">
      <summary>Your character in 3D</summary>
      {children}
    </details>
  );
}
