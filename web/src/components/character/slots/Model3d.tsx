import Link from "next/link";
import type { ReactNode } from "react";

import { Panel } from "@/components/ui/Panel";

/** The character page's way to the 3D viewer (M27-08). */
export const Model3dSlot: (props: { characterId: string }) => ReactNode = ({ characterId }) => (
  <Panel id="model" title="3D model">
    <p>See this character in 3D, from files you open in your browser. Nothing is uploaded.</p>
    <p>
      <Link href={`/c/${characterId}/model`} data-testid="model-link">
        Open the 3D viewer
      </Link>
    </p>
  </Panel>
);
