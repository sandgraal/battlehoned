import type { Metadata } from "next";

import { Placeholder } from "@/components/ui/Placeholder";

export const metadata: Metadata = { title: "Crew" };

export default function CrewPage() {
  return <Placeholder title="Crew" what="The players you keep in your crew book." words={["crew", "list"]} />;
}
