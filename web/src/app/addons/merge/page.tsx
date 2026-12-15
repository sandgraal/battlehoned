import type { Metadata } from "next";

import { Placeholder } from "@/components/ui/Placeholder";

export const metadata: Metadata = { title: "Merge settings" };

export default function MergeSettingsPage() {
  return <Placeholder title="Merge settings" what="Merge one SavedVariables file into another character's." words={["sv", "merge", "--help"]} />;
}
