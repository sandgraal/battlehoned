// Probe from review of m27/19-20-addons-backups; reproduces planForCommand
// dropping an addon folder named "--flavor=…" that sits after "--" in the
// page's own `addons update` command, so Apply on my PC queues a different
// (smaller) update than the command it stands for.
//   npx vitest run --config tests/review/vitest.config.ts
import { describe, expect, it } from "vitest";

import { planForCommand } from "@/components/addons/actionPlans";
import { localCommand } from "@/lib/addons";

function updateCommand(folders: string[]): string {
  const c = localCommand("addons", "update", "--flavor=_retail_", "--", ...folders);
  expect(c.refused).toBeUndefined();
  return c.command;
}

describe("planForCommand reads back every folder the update command names", () => {
  it("positive control: ordinary folders round-trip", () => {
    const plan = planForCommand(updateCommand(["Keep", "My Addon"]));
    expect(plan).toEqual({ kind: "addons_update", body: { addons: ["Keep", "My Addon"], all: false } });
  });

  it("a folder named like the flavor option, after --, stays in the plan", () => {
    // The command updates both folders; a plan that names only "Keep" is not
    // that command. A plan of a different set, or none, is the defect.
    const plan = planForCommand(updateCommand(["Keep", "--flavor=_x_"]));
    expect(plan).toEqual({ kind: "addons_update", body: { addons: ["Keep", "--flavor=_x_"], all: false } });
  });
});
