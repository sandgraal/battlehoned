import { BATTLEHONED } from "@/lib/command";
import type { ReactNode } from "react";

import { InTerminal } from "@/components/character/InTerminal";
import { ModelViewer } from "@/components/model3d/ModelViewer";
import { LabAddonLink } from "@/components/ui/LabAddonLink";
import { LocalCommand } from "@/components/ui/LocalCommand";

/** Below the gear: the 3D viewer (M27-08), and how to make the files it opens. */
export const Model3dSlot: (props: { art: string | null }) => ReactNode = ({ art }) => (
  <div className="model-slot" data-testid="model-panel">
    <ModelViewer art={art} />
    <details className="notes">
      <summary>How to make the model</summary>
      <p>
        On your computer, with the lab-addon on and after a logout or /reload, this draws the character you played last.
      </p>
      <LabAddonLink />
      <p className="muted small">It prints where it wrote the .glb file. That folder is the one to choose above.</p>
      <InTerminal>
        <LocalCommand words={[...BATTLEHONED, "char", "model"]} label="Make the 3D model" />
        <p className="muted small">
          Add <code>--character</code> for another one.
        </p>
      </InTerminal>
    </details>
  </div>
);
