import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// The crew pages (M27-28) on the constructed demo book (fixtures/crew/).
test.use({ storageState: POSIX_KEPT });

test.beforeEach(async ({ page, baseURL }) => {
  const own = new URL(baseURL ?? "").origin;
  await page.route(
    (url) => url.origin !== own,
    (route) => route.abort(),
  );
});

test("the book lists, filters and pages", async ({ page }) => {
  await page.goto("/crew");
  await expect(page.getByTestId("crew-owner")).toContainText("Demo Hero (Demo Realm). One book is shown at a time.");
  await expect(page.getByTestId("crew-stale")).toContainText("60 of 60 players");
  await expect(page.getByTestId("crew-card-enemies")).toBeVisible();
  await expect(page.getByTestId("crew-card-friends")).toBeVisible();
  await expect(page.getByTestId("crew-row")).toHaveCount(25);
  await expect(page.getByTestId("crew-pager-page")).toContainText("Page 1 of 3 (60 players)");

  await page.getByTestId("crew-next").click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByTestId("crew-pager-page")).toContainText("Page 2 of 3");
  await page.getByTestId("crew-next").click();
  await expect(page.getByTestId("crew-row")).toHaveCount(10);

  await page.goto("/crew?rating=good");
  await expect(page.getByTestId("crew-row")).toHaveCount(9);
  await page.goto("/crew?q=zzz");
  await expect(page.getByTestId("crew-none")).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("the filter form narrows the table", async ({ page }) => {
  await page.goto("/crew");
  await page.getByTestId("crew-q").fill("Demoplayer1");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/q=Demoplayer1/);
  await expect(page.getByTestId("crew-row")).toHaveCount(10);
});

test("hostile text is shown as text", async ({ page }) => {
  await page.goto("/crew?q=Evil");
  await expect(page.getByTestId("crew-row")).toHaveCount(1);
  await expect(page.getByTestId("crew-row")).toContainText("⟨U+202E⟩");
  await expect(page.getByTestId("crew-row")).toContainText("<img src=x onerror=alert(1)>");
  await expect(page.locator("main img[src='x']")).toHaveCount(0);
});

test("a player's page shows fights and matches and offers the plans as commands", async ({ page }) => {
  await page.goto("/crew/player/Demoplayer00-DemoRealm");
  await expect(page.getByTestId("crew-player-rating")).toContainText("good");
  await expect(page.getByTestId("crew-fights").locator("tbody tr")).toHaveCount(3);
  await expect(page.getByTestId("crew-matches").locator("li")).toHaveCount(2);
  await expect(page.getByTestId("crew-words-game")).toContainText("game folder");
  await expect(page.getByTestId("apply-on-pc")).toHaveCount(0);
  await page.getByTestId("crew-note-text").fill("bad | note");
  await expect(page.getByTestId("crew-note-problem")).toBeVisible();
  await page.getByTestId("crew-note-text").fill("a fine note");
  await expect(page.getByTestId("crew-player-actions")).toContainText("battlehoned crew note -- Demoplayer00-DemoRealm");
  expect((await page.goto("/crew/player/Nobody-Nowhere"))?.status()).toBe(404);
});

test("trade prices and Spy", async ({ page }) => {
  await page.goto("/crew/prices");
  await expect(page.getByTestId("crew-prices")).toContainText("Linen Cloth");
  await expect(page.getByTestId("crew-prices")).toContainText("15s");
  await page.goto("/crew/spy");
  await expect(page.getByTestId("crew-spy-page")).toContainText("kill on sight");
});
