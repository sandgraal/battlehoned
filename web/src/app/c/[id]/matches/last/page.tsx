import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { matchHref, MatchesSignedOut } from "@/components/matches/shared";
import { getMatchBook } from "@/lib/matchbook";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Last battleground" };

/** The newest synced battleground, or the empty history. */
export default async function LastMatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const book = await getMatchBook(id);
  if (book.kind === "not-found") notFound();
  if (book.kind === "signed-out") return <MatchesSignedOut title="Battleground" />;
  const [newest] = book.matches;
  redirect(newest ? matchHref(id, newest.match_id) : `/c/${id}/matches`);
}
