import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// Your deaths on the practice page (M28-14), from the demo's report fixtures:
// the demo's captured log holds no death of the player's, so the panel says so.
// The deaths themselves are graded in tests/unit/death-review.test.tsx on the
// real slice in web/fixtures/practice/deaths/.

test.use({ storageState: POSIX_KEPT });

test("practice: the deaths panel and its link", async ({ page }) => {
  await page.goto("/c/sandgraal-rizzen/practice");
  const panel = page.locator("#deaths");
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("deaths-none")).toContainText("No deaths of yours");
  await expect(page.getByRole("link", { name: "Your deaths" })).toHaveAttribute("href", "#deaths");
});

test("practice: no deaths panel before a practice report is synced", async ({ page }) => {
  await page.goto("/c/sandgraal-rizzen-first-sync/practice");
  await expect(page.locator("#deaths")).toHaveCount(0);
});
