import { PageBanner } from "@/components/Scenery";
import type { FlavorView } from "@/lib/addons";
import { fromIso } from "@/lib/addons";
import type { PlanRecord } from "@/lib/planstate";

import { ShellSwitch } from "@/components/shell/ShellSwitch";

import { AddonsExplorer } from "./AddonsExplorer";
import { PlanScope } from "./PlanScope";
import styles from "./addons.module.css";

/**
 * The addons page: the local `wowlab ui` Addons view, read from the reports
 * the player's own sync sent, as a list to pick from and one addon's detail
 * at a time (M28-08). Private to that player.
 */
export function AddonsView({
  flavors,
  syncedAt,
  plans = [],
  folder = null,
  addon = null,
}: {
  flavors: FlavorView[];
  syncedAt: string | null;
  plans?: PlanRecord[];
  folder?: string | null;
  addon?: string | null;
}) {
  return (
    <PlanScope single={flavors.length <= 1}>
      <div data-testid="addons-page">
        <PageBanner name="banner-addons" />
        <header className="page-head">
          <p className="eyebrow">Your computer · Interface/AddOns</p>
          <h1>Addons</h1>
          <p className="small muted">
            Only you see this page.{" "}
            {syncedAt ? <>From the reports your computer last sent, {fromIso(syncedAt)}.</> : null}
          </p>
        </header>

        <details className={styles.local} data-testid="local-only">
          <summary>
            <strong>Changes happen on your computer.</strong> This site never writes to your game folder.
          </summary>
          <p>
            A button queues the change: the companion makes it when it is running and the game is closed, taking a
            snapshot first. Each change also comes as the exact command to copy into a terminal there; it shows its
            plan first, and <code>wowlab undo</code> reverses it. Pick the shell you paste into: the commands are
            quoted for it.
          </p>
          <ShellSwitch />
        </details>

        <AddonsExplorer key={`${folder}\u0000${addon}`} flavors={flavors} plans={plans} folder={folder} addon={addon} />
      </div>
    </PlanScope>
  );
}
