import type { Metadata } from "next";

import { Placeholder } from "@/components/ui/Placeholder";

export const metadata: Metadata = { title: "Items" };

export default function ItemsPage() {
  return <Placeholder title="Items" what="Where an item drops and who sells it." words={["lookup", "--help"]} />;
}
