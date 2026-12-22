import type { Metadata } from "next";

import { NeedsApp } from "@/components/ui/NeedsApp";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Keybinds and macros" };

/** Where "Keybinds & macros" goes while no character has sent its keys (M30-13). */
export default function KeybindsNeedAppPage() {
  return (
    <NeedsApp
      title="Keybinds and macros"
      says="Every key and macro of your character in one place, with checks on your macros; this needs the app on your computer to read and send them."
      adds="Setting up the app on your computer sends your keys and macros, and this page then shows them."
    />
  );
}
