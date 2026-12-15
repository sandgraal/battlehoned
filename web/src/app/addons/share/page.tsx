import type { Metadata } from "next";

import { Placeholder } from "@/components/ui/Placeholder";

export const metadata: Metadata = { title: "Share strings" };

export default function ShareStringsPage() {
  return <Placeholder title="Share strings" what="What a pasted share string holds." words={["share", "show", "--help"]} />;
}
