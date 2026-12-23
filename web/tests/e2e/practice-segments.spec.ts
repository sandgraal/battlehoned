import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// Segments, compare, keep and goals on the practice page (M27-12), from the
// demo's report fixtures. No plan kind is live yet, so each change shows the
// command alone.

test.use({ storageState: POSIX_KEPT });

test("practice: the segments, keeping one, and goals as commands", async ({ page }) => {
  await page.goto("/c/sandgraal-rizzen/practice");
  const table = page.getByTestId("segments-table");
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(table).toContainText("Vampiric Duskbat");
  await expect(page.getByTestId("compare-needs-two")).toBeVisible();

  const keep = page.getByTestId("keep-action");
  await page.getByTestId("keep-label").fill("opener");
  await expect(keep).toContainText("battlehoned log practice-save --segment 1");
  await expect(keep).toContainText("opener");
  await expect(keep.getByRole("button", { name: "Apply on my PC" })).toHaveCount(0);

  await page.getByTestId("goal-metric").selectOption("dps");
  await page.getByTestId("goal-target").fill("12.5");
  await expect(page.getByTestId("goal-set-action")).toContainText("battlehoned log practice-goal set dps 12.5");
  await expect(page.getByTestId("goal-remove-action")).toContainText("battlehoned log practice-goal remove");

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("practice: nothing synced says what to run", async ({ page }) => {
  await page.goto("/c/sandgraal-rizzen-first-sync/practice");
  await expect(page.getByTestId("empty-report")).toContainText("battlehoned log practice");
});
