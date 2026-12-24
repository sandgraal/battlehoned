"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { Computer } from "@/lib/syncwords";

const State = createContext<Computer>("unknown");

/** What the empty states under it may say of the player's computer (M31-08). */
export function ComputerProvider({ computer, children }: { computer: Computer; children: ReactNode }) {
  return <State.Provider value={computer}>{children}</State.Provider>;
}

export function useComputer(): Computer {
  return useContext(State);
}
