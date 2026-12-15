import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Placeholder } from "@/components/ui/Placeholder";
import { isKnownRoute } from "@/lib/characters";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Talents" };

export default async function TalentsPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isKnownRoute((await params).id)) notFound();
  return <Placeholder title="Talents" what="Your talent tree and the plans you have saved." words={["talents", "char"]} />;
}
