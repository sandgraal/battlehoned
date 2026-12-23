import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// Saved looks (M27-21) on the fixture's one look.
test.use({ storageState: POSIX_KEPT });

const ID = "sandgraal-rizzen";

test.beforeEach(async ({ page, baseURL }) => {
  const own = new URL(baseURL ?? "").origin;
  await page.route(
    (url) => url.origin !== own,
    (route) => route.abort(),
  );
});

test("a look is listed, edited, compared and turned into a command", async ({ page }) => {
  await page.goto(`/c/${ID}/looks`);
  await expect(page.getByTestId("looks-list")).toContainText("constructed-look");
  await expect(page.getByTestId("looks-summary")).toHaveText("Same choice on 2 option(s), different on 0.");

  await page.getByTestId("look-value-1").fill("9");
  await expect(page.getByTestId("looks-summary")).toHaveText("Same choice on 1 option(s), different on 1.");
  await page.getByTestId("look-name").fill("my-look");
  await expect(page.getByTestId("local-command-text")).toContainText("battlehoned looks save --race=1 --sex=0");
  await expect(page.getByTestId("apply-on-pc")).toHaveCount(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("a character that does not exist is a 404", async ({ page }) => {
  expect((await page.goto("/c/nobody/looks"))?.status()).toBe(404);
});
