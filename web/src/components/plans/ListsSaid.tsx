"use client";

import { createContext, useContext, type ReactNode } from "react";

const Said = createContext(false);

/** A page that already says its lists are behind, so its buttons do not say it again. */
export function ListsSaidProvider({ said, children }: { said: boolean; children: ReactNode }) {
  return <Said.Provider value={said}>{children}</Said.Provider>;
}

export function useListsSaid(): boolean {
  return useContext(Said);
}
