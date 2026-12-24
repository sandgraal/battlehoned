import { expect, test } from "@playwright/test";

import doctor from "../../fixtures/reports/doctor.json" with { type: "json" };
import snapList from "../../fixtures/reports/snap-list.json" with { type: "json" };
import { signIn, startStandIn, type StandIn } from "./standin";

// A pressed button follows its plan to the end (M30-29), against a stand-in
// (`standin.ts`) holding one plan; the test moves its status as the companion
// would.

const PLAN = "11111111-1111-4111-8111-111111111111";
const CHANGE = "0000000001-d08d8161";

let standIn: StandIn;
let plan: Record<string, unknown> | null = null;

const sent = "2026-12-14T00:00:00Z";
const reports = [
  { ...snapList, synced_at: sent },
  {
    ...doctor,
    synced_at: sent,
    body: {
      ...doctor.body,
      store: { ...doctor.body.store, last_transaction: { id: CHANGE, label: "constructed change", state: "committed" } },
    },
  },
];

function queued(kind: string, body: Record<string, unknown>): Record<string, unknown> {
  const now = Date.now();
  return {
    id: PLAN,
    kind,
    body,
    status: "pending",
    created_at: new Date(now).toISOString(),
    decided_at: null,
    expires_at: new Date(now + 86_400_000).toISOString(),
    snapshot_id: null,
  };
}

/** As the companion would move it. */
function move(status: string): void {
  plan = { ...plan, status, decided_at: status === "applied" ? new Date().toISOString() : null };
}

test.beforeAll(async () => {
  standIn = await startStandIn((table, method) => {
    if (table === "reports") return reports;
    if (table !== "plans") return [];
    if (method === "POST") plan = queued("snap_create", {});
    return plan ? [plan] : [];
  });
});

test.afterAll(async () => {
  await standIn.close();
});

test("Back up now goes from pressed to waiting to done", async ({ page, context }) => {
  plan = null;
  await signIn(page, context, standIn.origin);
  await page.goto(`${standIn.origin}/backups`);
  const box = page.getByTestId("take-backup");
  const button = box.getByTestId("apply-on-pc");
  await button.click();
  await expect(button).toBeDisabled();
  await expect(button).toHaveText("Queued");
  await expect(box.getByTestId("plan-follow")).toHaveAttribute("data-phase", "waiting");
  await expect(box.getByTestId("apply-on-pc-said")).toContainText("Waiting for the app on your computer");

  // A reload shows it still waiting, and follows it too.
  await page.reload();
  const note = page.getByTestId("plan-state").first();
  await expect(note).toHaveAttribute("data-state", "waiting");
  await expect(note).toContainText("Start the app");
  await button.click();
  await expect(box.getByTestId("plan-follow")).toHaveAttribute("data-phase", "waiting");

  // The companion takes it, then applies it.
  move("claimed");
  await expect(note).toContainText("Being applied", { timeout: 40_000 });
  await expect(note).not.toContainText("Start the app");
  move("applied");
  await expect(box.getByTestId("plan-follow")).toHaveAttribute("data-phase", "applied", { timeout: 40_000 });
  await expect(box.getByTestId("apply-on-pc-said")).toContainText("Done: applied on your computer.");
  await expect(button).toBeEnabled();
  await expect(button).toHaveText("Back up now");

  // The page's own data was read again, and it says the list is behind, once.
  await expect(note).toHaveAttribute("data-state", "applied");
  await expect(page.getByTestId("backup-status")).toContainText("does not show it yet");
  await expect(page.getByTestId("backup-behind")).toContainText("Sync now");
  await expect(box.getByTestId("apply-on-pc-said")).toHaveText(/Done: applied on your computer\.$/);
  await expect(page.getByText("Sync now")).toHaveCount(1);
});

test("an applied undo is not offered a second time", async ({ page, context }) => {
  plan = { ...queued("undo", { expect: CHANGE }), status: "applied", decided_at: new Date().toISOString() };
  await signIn(page, context, standIn.origin);
  await page.goto(`${standIn.origin}/backups`);
  const undo = page.getByTestId("undo-last");
  await expect(undo.getByTestId("undo-done")).toContainText("was undone on your computer");
  await expect(undo.getByTestId("apply-on-pc")).toHaveCount(0);
});

test("a later change is not hidden behind the one the report names", async ({ page, context }) => {
  plan = { ...queued("cvar_set", {}), status: "applied", decided_at: new Date().toISOString(), snapshot_id: "constructed" };
  await signIn(page, context, standIn.origin);
  await page.goto(`${standIn.origin}/backups`);
  const undo = page.getByTestId("undo-last");
  await expect(undo.getByTestId("undo-newer")).toContainText("A newer change was made from this site");
  await expect(undo).not.toContainText("constructed change");
  await expect(undo.getByTestId("apply-on-pc")).toHaveCount(0);
  await expect(undo.getByTestId("local-command-text")).toContainText("battlehoned undo");
  await expect(page.getByText("Sync now")).toHaveCount(1);
});
