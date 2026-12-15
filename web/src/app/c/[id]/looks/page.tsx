import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Placeholder } from "@/components/ui/Placeholder";
import { isKnownRoute } from "@/lib/characters";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Looks" };

export default async function LooksPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isKnownRoute((await params).id)) notFound();
  return <Placeholder title="Looks" what="Your saved looks, side by side." words={["looks", "show"]} />;
}
