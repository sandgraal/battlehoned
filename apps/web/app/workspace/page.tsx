import type { Metadata } from "next";

import { WorkspaceView } from "@/components/workspace/WorkspaceView";

export const metadata: Metadata = {
  title: "Workspace — GSE-Architect",
  description:
    "Your local sequences, collections, variables and macros, kept as immutable revisions on this device.",
};

/**
 * `/workspace` — the collections tree and creation CRUD (M2-02). The tree and
 * its actions are interactive, so the work happens in the `WorkspaceView`
 * client component; this route is the server entry that mounts it.
 */
export default function WorkspacePage() {
  return <WorkspaceView />;
}
