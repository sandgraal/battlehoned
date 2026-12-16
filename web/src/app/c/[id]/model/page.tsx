import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ModelViewer } from "@/components/model3d/ModelViewer";
import { LabAddonLink } from "@/components/ui/LabAddonLink";
import { LocalCommand } from "@/components/ui/LocalCommand";
import { Panel } from "@/components/ui/Panel";
import { isKnownRoute } from "@/lib/characters";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "3D model" };

export default async function ThreeDModelPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isKnownRoute((await params).id)) notFound();
  return (
    <div>
      <h1>3D model</h1>
      <p>Your character in 3D, drawn in this browser from files you open. The site never gets them.</p>

      <Panel title="Make the model">
        <p>
          On your computer, with the lab-addon on and after a logout or /reload, this draws the character you played
          last. Add <code>--character</code> for another one.
        </p>
        <LabAddonLink />
        <LocalCommand words={["uv", "run", "wowlab", "char", "model"]} label="Make the 3D model" />
        <p className="muted small">It prints where it wrote the .glb file. That folder is the one to pick below.</p>
      </Panel>

      <Panel title="Open it">
        <ModelViewer />
      </Panel>
    </div>
  );
}
