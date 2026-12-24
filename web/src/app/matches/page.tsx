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
      says="This needs the app on your computer to send your battlegrounds."
      adds="Once it is set up, this page lists each battleground with its damage, healing and deaths."
    />
  );
}
