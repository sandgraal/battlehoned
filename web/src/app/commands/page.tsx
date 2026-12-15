import type { Metadata } from "next";

import { Placeholder } from "@/components/ui/Placeholder";

export const metadata: Metadata = { title: "Commands" };

export default function CommandsPage() {
  return <Placeholder title="Commands" what="Every wowlab command, ready to copy." words={["--help"]} />;
}
