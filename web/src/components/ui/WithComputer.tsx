import type { ReactNode } from "react";

import { computerHere } from "@/lib/connected";

import { ComputerProvider } from "./ComputerContext";

/** The layout of every section with a sync-fed empty state: it tells them about the computer. */
export default async function WithComputer({ children }: { children: ReactNode }) {
  return <ComputerProvider computer={await computerHere()}>{children}</ComputerProvider>;
}
