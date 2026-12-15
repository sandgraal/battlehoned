import type { Metadata } from "next";

import { Roster } from "@/components/roster/Roster";
import { getRoster } from "@/lib/roster";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "My characters" };

export default async function MyCharactersPage() {
  return <Roster result={await getRoster()} />;
}
