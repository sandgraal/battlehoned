import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import bindsRow from "../../fixtures/keybinds/constructed/binds-list.json";
import { flavorView } from "@/lib/addons";
import { DEMO_REPORTS, groupReports } from "@/lib/addons-data";
import { characterFolder, characterSpec } from "@/lib/keybinds";
import {
  addonsPlan,
  planCharacter,
  profileOfLabel,
  profilePlan,
  proposalPlan,
  queuePlan,
  queueWords,
  type Plan,
  type PlansClient,
} from "@/lib/plans";
import { backupsView } from "@/lib/practice";
import { withChange, type Change } from "@/lib/proposal";
import { readReport, type ReportBodies } from "@/lib/reports";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient }));

const { ApplyOnMyPc } = await import("@/components/ApplyOnMyPc");
const { PlanSetupProvider } = await import("@/components/PlanSetup");
const { planSetup } = await import("@/lib/player");

// Apply on my PC (M26-16). The plans the pages build from the demo fixtures
// are committed under web/fixtures/plans/ (WEB_WRITE_PLANS=1 rewrites them);
// lab/core/tests/test_syncplan.py proves battlehoned takes each one, and
// tests/web/test_plans_migration.py that the database does.

const DIR = fileURLToPath(new URL("../../fixtures/plans/", import.meta.url));
const ON = { kind: "on" as const };

const binds = readReport("binds list", bindsRow.body) as ReportBodies["binds list"];
const folder = characterFolder(binds);
const spec = characterSpec(binds, null, null, null);

function keybindChanges(): Change[] {
  let c: Change[] = [];
  c = withChange(c, { op: "bind", key: "SHIFT-2", command: "ACTIONBUTTON7" });
  c = withChange(c, { op: "unbind", key: "NUMPADPLUS" });
  c = withChange(c, { op: "macro add", scope: "character", name: "Bolt", body: '#showtooltip\n/cast Shadow Bolt\n/say "Bolt!"' });
  return withChange(c, { op: "macro remove", scope: "account", id: "0000000000000001", name: "Old" });
}

function demoAddonsPlan(): Plan {
  const view = groupReports(DEMO_REPORTS).map((f) => flavorView(f, new Date("2026-12-14T09:08:07Z")));
  for (const f of view) {
    for (const row of f.rows ?? []) {
      for (const a of row.actions) if (a.plan) return a.plan;
    }
  }
  throw new Error("the demo addons offer no plan");
}

const SCENARIOS: Record<string, () => Plan | null> = {
  "proposal.json": () => proposalPlan(spec, folder, keybindChanges()),
  "addons.json": demoAddonsPlan,
  "profile.json": () => profilePlan("addons-forever-20261214"),
};

describe("the plans the pages queue", () => {
  for (const [file, make] of Object.entries(SCENARIOS)) {
    it(`${file} is the committed example`, () => {
      const plan = make();
      expect(plan).not.toBeNull();
      const text = `${JSON.stringify(plan, null, 2)}\n`;
      if (process.env.WEB_WRITE_PLANS === "1") writeFileSync(`${DIR}${file}`, text);
      expect(readFileSync(`${DIR}${file}`, "utf8")).toBe(text);
    });
  }

  it("a proposal plan carries each op's own fields only, never the display name or file bytes", () => {
    const plan = proposalPlan(spec, folder, keybindChanges());
    if (plan?.kind !== "proposal") throw new Error("no plan");
    expect(plan.body.character).toBe("1/Sandgraal-Rizzen");
    expect(plan.body.changes.at(-1)).toEqual({ op: "macro remove", scope: "account", id: "0000000000000001" });
    expect(JSON.stringify(plan)).not.toContain("Old");
  });

  it("refuses what battlehoned would refuse", () => {
    expect(proposalPlan(spec, folder, [])).toBeNull();
    expect(proposalPlan(null, folder, keybindChanges())).toBeNull();
    expect(proposalPlan(spec, folder, [{ op: "bind", key: "Q", command: "SPELL Fear" }])).toBeNull();
    expect(planCharacter("Sandgraal-Rizzen")).toBeNull();
    expect(planCharacter("1/Sand\u202egraal")).toBeNull();
    expect(planCharacter("1/a/b")).toBeNull();
    expect(addonsPlan("1/A", "../Evil", "enabled")).toBeNull();
    expect(addonsPlan("1/A", "Evil\u2066", "enabled")).toBeNull();
    expect(addonsPlan("1/A", "", "enabled")).toBeNull();
    expect(profilePlan("-rf")).toBeNull();
    expect(profilePlan("a b")).toBeNull();
    expect(profileOfLabel("profile:keys presets=bindings")).toBe("keys");
    expect(profileOfLabel("deleted-profile:keys")).toBeNull();
    expect(profileOfLabel("my snapshot")).toBeNull();
  });

  it("the backups list offers a profile's own apply", () => {
    const view = backupsView(
      {
        snapshots: [
          { id: "20261214T090000Z-aaaa", created_at: "2026-12-14T09:00:00Z", label: "profile:keys presets=bindings", flavor_folder: "_forever_", files: 3, bytes: 10 },
          { id: "20261214T080000Z-bbbb", created_at: "2026-12-14T08:00:00Z", label: "before raid", flavor_folder: "_forever_", files: 3, bytes: 10 },
        ],
        damaged: [],
      } as never,
      null,
    );
    expect(view.snapshots.map((s) => [s.profile, s.profileApply])).toEqual([
      [null, null],
      ["keys", "battlehoned profile apply -- keys"],
    ]);
  });
});

describe("queueing", () => {
  function client(reply: { data: unknown; error: unknown }) {
    const inserted: unknown[] = [];
    const c = {
      from(table: string) {
        expect(table).toBe("plans");
        return {
          insert(row: unknown) {
            inserted.push(row);
            return { select: () => ({ single: () => Promise.resolve(reply) }) };
          },
        };
      },
    } as unknown as PlansClient;
    return { c, inserted };
  }
  const plan = profilePlan("keys");
  if (!plan) throw new Error("no plan");

  it("inserts the kind and the body only: the database sets the owner, status and expiry", async () => {
    const { c, inserted } = client({ data: { id: "p1", expires_at: "2026-12-15T09:00:00Z" }, error: null });
    expect(await queuePlan(c, plan)).toEqual({ kind: "queued", id: "p1", expiresAt: "2026-12-15T09:00:00Z" });
    expect(inserted).toEqual([{ kind: "profile", body: { profile: "keys" } }]);
  });

  it("says what went wrong", async () => {
    for (const [code, kind] of [["23503", "no-device"], ["54000", "too-many"], ["42501", "failed"]] as const) {
      const { c } = client({ data: null, error: { code, message: "x" } });
      const result = await queuePlan(c, plan);
      expect(result.kind).toBe(kind);
      expect(queueWords(result)).toMatch(/\S/);
    }
    const queued = queueWords({ kind: "queued", id: "p", expiresAt: "" });
    expect(queued).toContain("start the app there");
    expect(queued).not.toContain("battlehoned ");
    // ADR-0054: the press is the yes; the words promise no second question.
    expect(queued).toContain("app applies it as soon as the game is closed");
    expect(queued).not.toMatch(/say yes|only if you/);
  });
});

describe("the button", () => {
  const plan = profilePlan("keys");

  it("is hidden without the player's session, and makes no connection", async () => {
    expect(await planSetup({ env: {} })).toEqual({ kind: "off" });
    expect(renderToStaticMarkup(<ApplyOnMyPc setup={{ kind: "off" }} plan={plan} />)).toBe("");
    expect(renderToStaticMarkup(<ApplyOnMyPc plan={plan} />)).toBe("");
    expect(createClient).not.toHaveBeenCalled();
  });

  it("is hidden with no plan to queue", () => {
    expect(renderToStaticMarkup(<ApplyOnMyPc setup={ON} plan={null} />)).toBe("");
  });

  it("shows when signed in, from the page's setup or its own", () => {
    for (const html of [
      renderToStaticMarkup(<ApplyOnMyPc setup={ON} plan={plan} />),
      renderToStaticMarkup(
        <PlanSetupProvider setup={ON}>
          <ApplyOnMyPc plan={plan} testId="apply-profile-0" />
        </PlanSetupProvider>,
      ),
    ]) {
      expect(html).toContain("Apply on my PC");
      expect(html).toMatch(/data-testid="apply-(on-pc|profile-0)"/);
    }
    // Rendering connects nothing; only a press does.
    expect(createClient).not.toHaveBeenCalled();
  });
});
