import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Placeholder } from "@/components/ui/Placeholder";
import { isKnownRoute } from "@/lib/characters";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Opponents" };

export default async function OpponentsPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isKnownRoute((await params).id)) notFound();
  return <Placeholder title="Opponents" what="Your record against the players you have met." words={["char", "pvp"]} />;
}
