import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Placeholder } from "@/components/ui/Placeholder";
import { isKnownRoute } from "@/lib/characters";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "3D model" };

export default async function ThreeDModelPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isKnownRoute((await params).id)) notFound();
  return <Placeholder title="3D model" what="Your character in 3D, from files you open in your browser." words={["char", "model"]} />;
}
