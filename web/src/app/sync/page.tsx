import type { Metadata } from "next";

import { Placeholder } from "@/components/ui/Placeholder";

export const metadata: Metadata = { title: "Sync and setup" };

export default function SyncAndSetupPage() {
  return <Placeholder title="Sync and setup" what="Your computers, what they sent and how to set them up." words={["sync", "log"]} />;
}
