import type { Metadata } from "next";

import { NeedsApp } from "@/components/ui/NeedsApp";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Matches" };

/** Where "Matches" goes while no character has sent its matches (M30-13). */
export default function MatchesNeedAppPage() {
  return (
    <NeedsApp
      title="Matches"
      says="One recap for each battleground you play, with damage, healing and deaths; this needs the app on your computer to read your game's combat log."
      adds="Setting up the app on your computer sends your battlegrounds, and this page then lists them."
    />
  );
}
