"use client";

import { createContext, useContext, type ReactNode } from "react";

import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import type { Plan } from "@/lib/plans";

/**
 * A plan names no game folder: `battlehoned sync apply` runs it on whichever flavor
 * it is started for. A page that shows more than one flavor therefore offers
 * no Apply for a plan read from one flavor's command (the command, which
 * names its flavor, stays).
 */
const Single = createContext(true);

export function PlanScope({
  single,
  children,
}: {
  single: boolean;
  children: ReactNode;
}) {
  return <Single.Provider value={single}>{children}</Single.Provider>;
}

export function usePlanScopeSingle(): boolean {
  return useContext(Single);
}

/** Apply on my PC for a plan read from a flavor's command, only when the page shows one flavor. */
export function ScopedApply({ plan }: { plan: Plan }) {
  return usePlanScopeSingle() ? <ApplyOnMyPc plan={plan} /> : null;
}
