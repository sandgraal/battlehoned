"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { PlanSetup } from "@/lib/plans";

const Setup = createContext<PlanSetup>({ kind: "off" });

/** Whether the buttons under it may queue plans (M26-16): only with the player's own session. */
export function PlanSetupProvider({ setup, children }: { setup: PlanSetup; children: ReactNode }) {
  return <Setup.Provider value={setup}>{children}</Setup.Provider>;
}

export function usePlanSetup(): PlanSetup {
  return useContext(Setup);
}
