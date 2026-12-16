import type { Metadata } from "next";

import { Roster } from "@/components/roster/Roster";
import { PageBanner } from "@/components/Scenery";
import { getRoster } from "@/lib/roster";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "My characters" };

export default async function MyCharactersPage() {
  const result = await getRoster();
  return (
    <>
      <PageBanner name="throne-room" />
      <Roster result={result} />
    </>
  );
}
