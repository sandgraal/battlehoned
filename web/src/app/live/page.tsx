import type { Metadata } from "next";

import { Placeholder } from "@/components/ui/Placeholder";

export const metadata: Metadata = { title: "Live" };

export default function LivePage() {
  return <Placeholder title="Live" what="Your latest match, as it was." words={["live", "recap"]} />;
}
