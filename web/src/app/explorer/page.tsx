import type { Metadata } from "next";

import { Placeholder } from "@/components/ui/Placeholder";

export const metadata: Metadata = { title: "Explorer" };

export default function ExplorerPage() {
  return <Placeholder title="Explorer" what="What each file in your game folder is." words={["tree"]} />;
}
