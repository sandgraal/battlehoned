import { expect, test } from "@playwright/test";

// The M28-13 additions on the demo character.
const ID = "sandgraal-rizzen";

test.beforeEach(async ({ page, baseURL }) => {
  const own = new URL(baseURL ?? "").origin;
  await page.route(
    (url) => url.origin !== own,
    (route) => route.abort(),
  );
});

const fits = async (page: import("@playwright/test").Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
};

test("twink choices change what the gear marks", async ({ page }) => {
  await page.goto(`/c/${ID}`);
  await page.getByTestId("plan-twink").click();
  await expect(page.getByTestId("choice-aim")).toBeVisible();
  await page.getByTestId("choice-slots").getByLabel("Weapons").check();
  await expect(page.getByTestId("pick-1")).toHaveCount(0);
  await fits(page);
});

test("readiness, talents, keys, practice and simulation say what to do", async ({ page }) => {
  await page.goto(`/c/${ID}/readiness`);
  await expect(page.getByTestId("next-step").first()).toBeVisible();
  await fits(page);
  await page.goto(`/c/${ID}/talents`);
  await expect(page.locator(".talent-glyph").first()).toBeAttached();
  await expect(page.getByTestId("goal-body")).toContainText("saved plan");
  await fits(page);
  await page.goto(`/c/${ID}/practice`);
  await expect(page.getByTestId("killer-group").first()).toBeVisible();
  await fits(page);
  await page.goto(`/c/${ID}/simc`);
  await expect(page.getByTestId("simc-change").first()).toBeVisible();
  await fits(page);
  await page.goto(`/c/${ID}/keybinds`);
  await expect(page.getByTestId("keybinds-page")).toBeVisible();
  await fits(page);
});
