import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { NeedsApp } from "@/components/ui/NeedsApp";
import { menuCharacter } from "@/lib/firstcharacter";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Keybinds and macros" };

/** A visitor with a character goes to its page; otherwise this says what it needs. Where "Keybinds & macros" goes while no character has sent its keys (M30-13). */
export default async function KeybindsNeedAppPage() {
  const id = await menuCharacter();
  if (id) redirect(`/c/${encodeURIComponent(id)}/keybinds`);
  return (
    <NeedsApp
      title="Keybinds and macros"
      says="Every key and macro of your character in one place, with checks on your macros; this needs the app on your computer to read and send them."
      adds="Setting up the app on your computer sends your keys and macros, and this page then shows them."
    />
  );
}
