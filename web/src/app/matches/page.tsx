import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { NeedsApp } from "@/components/ui/NeedsApp";
import { menuCharacter } from "@/lib/firstcharacter";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Matches" };

/** A visitor with a character goes to its page; otherwise this says what it needs. Where "Matches" goes while no character has sent its matches (M30-13). */
export default async function MatchesNeedAppPage() {
  const id = await menuCharacter();
  if (id) redirect(`/c/${encodeURIComponent(id)}/matches`);
  return (
    <NeedsApp
      title="Matches"
      says="One recap for each battleground you play, with damage, healing and deaths; this needs the app on your computer to read your game's combat log."
      adds="Setting up the app on your computer sends your battlegrounds, and this page then lists them."
    />
  );
}
