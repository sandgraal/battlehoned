import { expect, test } from "@playwright/test";

import check from "../../fixtures/reports/addons-check.json" with { type: "json" };
import list from "../../fixtures/reports/addons-list.json" with { type: "json" };
import updates from "../../fixtures/reports/addons-updates.json" with { type: "json" };
import { signIn, startStandIn, type StandIn } from "./standin";

// One plan shown by many rows is followed once (M30-29).

const PLAN = "22222222-2222-4222-8222-222222222222";

let standIn: StandIn;
let status = "pending";

test.beforeAll(async () => {
  const now = Date.now();
  standIn = await startStandIn((table) => {
    if (table === "reports") return [list, check, updates];
    if (table !== "plans") return [];
    return [
      {
        id: PLAN,
        kind: "addons_update",
        body: { all: true, addons: [] },
        status,
        created_at: new Date(now).toISOString(),
        decided_at: status === "pending" ? null : new Date().toISOString(),
        expires_at: new Date(now + 86_400_000).toISOString(),
      },
    ];
  });
});

test.afterAll(async () => {
  await standIn.close();
});

test("every row of one update shares one look and one re-read", async ({ page, context }) => {
  status = "pending";
  await signIn(page, context, standIn.origin);
  const looks: string[] = [];
  const reads: string[] = [];
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (url.pathname === "/api/plans") looks.push(r.url());
    else if (url.pathname === "/addons" && r.headers().rsc !== undefined && r.headers()["next-router-prefetch"] === undefined) {
      reads.push(r.url());
    }
  });
  await page.goto(`${standIn.origin}/addons`);
  const notes = page.getByTestId("plan-state");
  await expect.poll(() => notes.count()).toBeGreaterThan(1);
  status = "applied";
  await expect(notes.first()).toHaveAttribute("data-state", "applied", { timeout: 20_000 });
  // Long enough for a second follower's first look, had there been one.
  await page.waitForTimeout(2000);
  expect(looks).toHaveLength(1);
  expect(reads).toHaveLength(1);
});
