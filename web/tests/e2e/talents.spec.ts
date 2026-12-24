import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// The talent planner (M27-17) on the demo character's fixture tree.
test.use({ storageState: POSIX_KEPT });

const ID = "sandgraal-rizzen";

test.beforeEach(async ({ page, baseURL }) => {
  const own = new URL(baseURL ?? "").origin;
  await page.route(
    (url) => url.origin !== own,
    (route) => route.abort(),
  );
});

test("the tree is drawn, edited, compared and turned into a command", async ({ page }) => {
  await page.goto(`/c/${ID}/talents`);
  await expect(page.getByTestId("talent-tree").filter({ visible: true })).toHaveCount(3);
  await expect(page.getByTestId("talent-spent")).toContainText("21 points spent; the most at the top level is 51");
  await expect(page.getByTestId("talent-same")).toBeVisible();

  const free = page.getByRole("button", { name: /^Add a rank to .*: 0\// }).and(page.locator(":enabled"));
  await free.first().click();
  await expect(page.getByTestId("talent-spent")).toContainText("22 points spent; the most at the top level is 51");
  await expect(page.getByTestId("talent-differences").locator("tbody tr")).toHaveCount(1);

  await page.getByTestId("talent-name").fill("my-plan");
  await expect(page.getByTestId("local-command-text")).toContainText("battlehoned talents save --tree=1116");
  await expect(page.getByTestId("local-command-text")).toContainText("-- my-plan");
  // The demo has no signed-in player, so nothing can be queued.
  await expect(page.getByTestId("apply-on-pc")).toHaveCount(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("a character that does not exist is a 404", async ({ page }) => {
  expect((await page.goto("/c/nobody/talents"))?.status()).toBe(404);
});
