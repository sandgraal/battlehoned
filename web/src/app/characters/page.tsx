import type { Metadata } from "next";

import { Placeholder } from "@/components/ui/Placeholder";

export const metadata: Metadata = { title: "My characters" };

export default function MyCharactersPage() {
  return <Placeholder title="My characters" what="Every character you have synced, at a glance." words={["char", "list", "--summary"]} />;
}
