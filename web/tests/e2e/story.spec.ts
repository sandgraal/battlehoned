import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// The timeline's story, the talent goals and the simulator guide (M28-05).
test.use({ storageState: POSIX_KEPT });

const ID = "sandgraal-rizzen";

test.beforeEach(async ({ page, baseURL }) => {
  const own = new URL(baseURL ?? "").origin;
  await page.route(
    (url) => url.origin !== own,
    (route) => route.abort(),
  );
});

async function fits(page: import("@playwright/test").Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test("the timeline filters, turns back time and shares only what is ticked", async ({ page }) => {
  await page.goto(`/c/${ID}/timeline`);
  await expect(page.getByTestId("timeline-entry")).toHaveCount(2);
  await expect(page.getByTestId("timeline-battle").first()).toBeVisible();
  await page.getByRole("button", { name: "Gear", exact: true }).click();
  await expect(page.getByTestId("timeline-entry")).toHaveCount(1);
  await expect(page.getByTestId("timeline-battle")).toHaveCount(0);

  await expect(page.getByTestId("tm-page")).toContainText("Level 30");
  await page.getByTestId("tm-slider").fill("0");
  await expect(page.getByTestId("tm-page")).toContainText("Level 13");
  await expect(page.getByTestId("tm-page")).toContainText("Native Branch of the Owl");
  await fits(page);

  await page.getByTestId("share-story").locator("summary").click();
  const href = (await page.getByTestId("story-open").getAttribute("href")) ?? "";
  await fits(page);
  await page.goto(href);
  await expect(page.getByTestId("story")).toContainText("An adventurer");
  await expect(page.getByTestId("story-unchecked")).toBeVisible();
  await expect(page.getByTestId("story")).not.toContainText("Sandgraal");
  await expect(page.getByTestId("story-gear")).toHaveCount(0);
  await expect(page.getByTestId("story-battles")).toHaveCount(0);
  await fits(page);
});

test("a later visit marks what is new", async ({ page }) => {
  // The mark is in place before the page's own scripts run. Set after a first
  // load, it could be overwritten by that load's effect, still to run.
  await page.addInitScript((key) => { window.localStorage.setItem(key, "2000-01-01"); }, `wl-timeline-seen:${ID}`);
  await page.goto(`/c/${ID}/timeline`);
  await expect(page.getByTestId("timeline-new")).toContainText("new since your last visit");
});

test("a broken story link says so", async ({ page }) => {
  await page.goto("/t#nothing!");
  await expect(page.getByTestId("story-none")).toBeVisible();
});

test("talent goals and the simulator guide", async ({ page }) => {
  await page.goto(`/c/${ID}/talents`);
  await expect(page.getByTestId("goal-body")).toContainText("General advice (not from your data)");
  await page.getByTestId("goal-raid").click();
  await expect(page.getByTestId("goal-body")).toContainText("syncs nothing about your raids");
  await fits(page);
  await page.goto(`/c/${ID}/simc`);
  await expect(page.getByTestId("sim-checks")).toContainText("Level 30");
  await page.getByTestId("sim-weights").check();
  await expect(page.getByTestId("sim-added")).toHaveText("calculate_scale_factors=1");
  const download = page.waitForEvent("download");
  await page.getByTestId("sim-download").click();
  expect((await download).suggestedFilename()).toBe("character.simc");
  await fits(page);
});
