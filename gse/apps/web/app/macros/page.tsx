import type { Metadata } from "next";

import { PlainMacroBuilder } from "@/components/macros/PlainMacroBuilder";

export const metadata: Metadata = {
  title: "Plain macros — GSE-Architect",
  description:
    "Build ordinary WoW character and account macros — conditionals, modifiers, castsequence, showtooltip and targeting — stored locally on this device.",
};

/**
 * `/macros` — the plain (non-GSE) macro builder (M12-01, ADR-0016). The builder
 * is interactive, so the work happens in the `PlainMacroBuilder` client
 * component; this route is the server entry that mounts it.
 */
export default function MacrosPage() {
  return <PlainMacroBuilder />;
}
