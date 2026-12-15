import { writeFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  loadOutOfDatePlan,
  mergePlan,
  mergeProblems,
  planKey,
  pinPlan,
  planForCommand,
  removeOrphansPlan,
  splitCommand,
  updatePlan,
  type MergeInput,
} from "@/components/addons/actionPlans";
import { withUnpin } from "@/components/addons/Commands";
import { flavorView, localCommand, type CommandAction } from "@/lib/addons";
import { DEMO_REPORTS, groupReports } from "@/lib/addons-data";
import { readPlan, type Plan } from "@/lib/plans";

// The addons page's actions as plans (M27-19): each action of the demo
// fixtures that a plan can carry yields a body of generated/plans.ts's shape,
// and `/api/plans`'s reader takes it. lab/core/tests/test_syncplan.py holds the
// same bodies to syncplan.py (WEB_DUMP_ADDON_PLANS=<file> writes them).

const views = groupReports(DEMO_REPORTS).map((f) =>
  flavorView(f, new Date("2026-12-14T09:08:07Z")),
);

function allActions(): CommandAction[] {
  return views.flatMap((v) => [
    ...v.toolbar,
    ...(v.rows ?? []).flatMap((r) => r.actions),
    ...v.issues.groups.flatMap((g) => [
      ...g.fixes,
      ...g.items.flatMap((i) => (i.fix ? [i.fix] : [])),
    ]),
    ...(v.updates ?? []).flatMap((u) => u.actions),
  ]);
}

const OK: MergeInput = {
  character: "Rizzen/Sandgraal",
  file: "Details.lua",
  source: "character",
  sourceCharacter: "Rizzen/Other",
  sourceSnapshot: "",
  base: "",
  keys: "",
  replace: false,
  take: "",
};

describe("the page's actions as plans", () => {
  const plans = withUnpin(allActions()).flatMap((a) => {
    const p =
      a.plan !== undefined
        ? a.plan
        : a.refused
          ? null
          : planForCommand(a.command);
    return p ? [p] : [];
  });

  it("reads each kind of action back from its command", () => {
    const kinds = new Set(plans.map((p) => p.kind));
    for (const k of [
      "addons_update",
      "addons_pin",
      "cvar_set",
      "sv_remove_orphans",
      "profile_save",
    ]) {
      expect(kinds, k).toContain(k);
    }
    expect(
      plans.some(
        (p) =>
          p.kind === "addons_pin" &&
          !(p.body as { pinned: boolean }).pinned,
      ),
    ).toBe(true);
    expect(
      plans.some(
        (p) => p.kind === "addons_update" && (p.body as { all: boolean }).all,
      ),
    ).toBe(true);
  });

  it("every plan is one /api/plans reads", () => {
    for (const p of plans)
      expect(readPlan({ kind: p.kind, body: p.body }), p.kind).not.toBeNull();
  });

  it("offers no plan for a per-addon copy or an install that needs a repository", () => {
    for (const a of allActions()) {
      if (
        /^uv run wowlab (addons install|profile save .*--subtree)/.test(
          a.command,
        )
      ) {
        expect(planForCommand(a.command), a.command).toBeNull();
      }
    }
  });

  it("writes the bodies for syncplan when asked", () => {
    const out = process.env.WEB_DUMP_ADDON_PLANS;
    if (out)
      writeFileSync(
        out,
        JSON.stringify([
          ...plans,
          mergePlan(OK),
          mergePlan({
            ...OK,
            source: "snapshot",
            sourceSnapshot: "20261214T070233.343067Z-d08d8161",
            base: "20261214T070246.534340Z-fbb39228",
            take: "ours",
          }),
        ]),
      );
  });
});

describe("builders refuse what syncplan refuses", () => {
  it("names", () => {
    expect(updatePlan([])).toBeNull();
    expect(updatePlan(["A", "a"])).toBeNull();
    expect(updatePlan(["../x"])).toBeNull();
    expect(
      updatePlan(Array.from({ length: 201 }, (_, i) => `A${i}`)),
    ).toBeNull();
    expect(pinPlan("a/b", true)).toBeNull();
    expect(pinPlan("Questie", false)?.body).toEqual({
      addon: "Questie",
      pinned: false,
    });
    expect(removeOrphansPlan("x:y")).toBeNull();
    expect(removeOrphansPlan(null)?.body).toEqual({
      character: null,
      addon: null,
    });
    expect(loadOutOfDatePlan().body).toEqual({
      name: "checkAddonVersion",
      value: "0",
    });
  });

  it("splits a quoted command back into its words", () => {
    const c = localCommand("addons", "pin", "--", "it's here");
    expect(splitCommand(c.command)).toEqual([
      "uv",
      "run",
      "wowlab",
      "addons",
      "pin",
      "--",
      "it's here",
    ]);
    expect(planForCommand(c.command)?.body).toEqual({
      addon: "it's here",
      pinned: true,
    });
    expect(
      planForCommand("uv run wowlab addons update --all -- Foo"),
    ).toBeNull();
    expect(planForCommand("rm -rf /")).toBeNull();
  });
});

describe("the sv merge form", () => {
  it("builds a character merge", () => {
    expect((mergePlan(OK) as Plan).body).toEqual({
      character: "Rizzen/Sandgraal",
      file: "Details.lua",
      source_character: "Rizzen/Other",
      source_snapshot: null,
      base: null,
      keys: [],
      replace: false,
      take: null,
    });
  });
  it("refuses what syncplan's validators refuse", () => {
    const bad: Partial<MergeInput>[] = [
      { file: "../Details.lua" },
      { file: "Details.txt" },
      { file: "C:Details.lua" },
      { character: "Sandgraal" },
      { sourceCharacter: "" },
      { source: "keys", keys: "" },
      { source: "snapshot", sourceSnapshot: "latest" },
      {
        source: "snapshot",
        sourceSnapshot: "20261214T070233.343067Z-d08d8161",
        base: "~1",
      },
      { replace: true },
      {
        source: "snapshot",
        sourceSnapshot: "20261214T070233.343067Z-d08d8161",
        base: "20261214T070246.534340Z-fbb39228",
        keys: "a=b",
        replace: true,
      },
      { keys: Array.from({ length: 33 }, (_, i) => `a${i}=b`).join("\n") },
      { keys: `${"a".repeat(513)}=b` },
      { keys: "a=b\u202e" },
    ];
    for (const b of bad) {
      const input = { ...OK, ...b };
      expect(mergePlan(input), JSON.stringify(b)).toBeNull();
      expect(mergeProblems(input).length, JSON.stringify(b)).toBeGreaterThan(0);
    }
  });
  it("takes keys alone and replace with keys", () => {
    expect(
      mergePlan({ ...OK, source: "keys", keys: "A.x=B.x\n\nA.y=B.y" })?.body,
    ).toMatchObject({ keys: ["A.x=B.x", "A.y=B.y"], source_character: null });
    expect(
      mergePlan({ ...OK, keys: "A=B", replace: true, take: "theirs" })?.body,
    ).toMatchObject({ replace: true, take: "theirs" });
  });
});

describe("more than one flavor on the page", () => {
  it("draws no Apply for a plan read from a command, and keeps the command", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { PlanSetupProvider } = await import("@/components/PlanSetup");
    const { PlanScope } = await import("@/components/addons/PlanScope");
    const { CommandItem } = await import("@/components/addons/Commands");
    const action: CommandAction = { label: "Update all", ...localCommand("addons", "update", "--all", "--flavor=_classic_") };
    const html = (single: boolean) =>
      renderToStaticMarkup(
        <PlanSetupProvider setup={{ kind: "on" }}>
          <PlanScope single={single}>
            <CommandItem action={action} />
          </PlanScope>
        </PlanSetupProvider>,
      );
    expect(html(true)).toContain('data-testid="apply-on-pc"');
    expect(html(false)).not.toContain("apply-on-pc");
    expect(html(false)).toContain("addons update --all --flavor=_classic_");
  });
  it("a folder named like the flavor option stays in the plan", () => {
    expect(planForCommand("uv run wowlab addons update --flavor=_x_ -- Keep --flavor=y")?.body).toEqual({
      addons: ["Keep", "--flavor=y"],
      all: false,
    });
  });
});

describe("typing and queueing (M27-19, review)", () => {
  it("a realm folder with a space is kept as typed and trimmed when the plan is built", () => {
    const input = { ...OK, character: "Area 52/Brakkazul ", sourceCharacter: " Area 52/Other" };
    expect(mergePlan(input)?.body).toMatchObject({ character: "Area 52/Brakkazul", source_character: "Area 52/Other" });
  });
  it("a different plan is a different button key, so a Queued never carries over", () => {
    const a = planKey({ kind: "snap_restore", body: { snapshot: "20261214T070233.343067Z-d08d8161", paths: null } });
    const b = planKey({ kind: "snap_restore", body: { snapshot: "20261214T070246.534340Z-fbb39228", paths: null } });
    expect(a).not.toBe(b);
    expect(a).toBe(planKey({ kind: "snap_restore", body: { snapshot: "20261214T070233.343067Z-d08d8161", paths: null } }));
  });
});
