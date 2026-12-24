import { expect, test, type Page } from "@playwright/test";

// The private match pages and the season with the opponents (M28-06), on the
// built app with the demo's constructed matches.

const BASE = "/c/sandgraal-rizzen";

async function noScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

test("the last battleground and all history are one click away", async ({ page }) => {
  const res = await page.goto(`${BASE}/matches`);
  expect(res?.headers()["cache-control"]).toContain("no-store");
  const cards = page.getByTestId("history-list").getByTestId("match-card");
  await expect(cards).toHaveCount(7);
  // The list comes first: no second copy of its top row, and no sentence on what a page with data needs.
  await expect(page.getByTestId("match-card")).toHaveCount(7);
  await expect(page.getByTestId("page-says")).toHaveCount(0);
  await expect(cards.first()).toContainText("Still being saved");
  await expect(cards.first()).toContainText(/killing blows? · \d+ deaths?/);
  await expect(cards.nth(1).getByTestId("status-badge")).toHaveCount(0);
  await noScroll(page);

  await page.getByRole("navigation", { name: "Result" }).getByRole("link", { name: "Defeat" }).click();
  await expect(page.getByTestId("match-count")).toContainText("3 of 7");

  await page.getByTestId("section-tabs").getByRole("link", { name: "Last battleground" }).click();
  await expect(page).toHaveURL(new RegExp(`${BASE}/matches/demo-wsg-0007$`));
  await expect(page.getByTestId("death-list")).toContainText("Duskmantle");
  await expect(page.getByTestId("death-list")).toContainText("with Ambush");
  await expect(page.getByTestId("match-opponents")).toContainText("Grimfang");
  await page.getByRole("link", { name: "← Earlier" }).click();
  await expect(page).toHaveURL(/demo-wsg-0006$/);
  await noScroll(page);
});

test("a long map name stays inside a 320 px screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`${BASE}/matches/demo-wsg-0007`);
  // No demo match has such a name: put one where the map's name is.
  await page.locator("h1 .recap-map").evaluate((el) => (el.textContent = "Kriegshymnenschlucht".repeat(2)));
  await noScroll(page);
});

test("the season sits with the opponents, with something to work on", async ({ page }) => {
  await page.goto(`${BASE}/opponents`);
  await expect(page.getByTestId("season").getByTestId("season-map")).toContainText("Warsong Gulch");
  await expect(page.getByTestId("finding").first()).toContainText("killed you");
  const warrior = page.getByTestId("enemy-class").filter({ hasText: "Mortal Strike" });
  await warrior.getByTestId("rival-note").locator("summary").click();
  await expect(warrior.locator("textarea")).toHaveValue(/Mostly Mortal Strike/);
  await noScroll(page);
});

test("a character with no matches says so, and an unknown one is a 404", async ({ page, request }) => {
  await page.goto("/c/sandgraal-rizzen-13/matches/last");
  const empty = page.getByTestId("no-matches");
  await expect(empty).toContainText("Your computer has not sent a battleground");
  await expect(empty.getByTestId("setup-button")).toHaveText("Set up your computer");
  expect((await request.get("/c/nobody/matches")).status()).toBe(404);
  expect((await request.get(`${BASE}/matches/no-such-match`)).status()).toBe(404);
});

test("practice shows whole-segment figures by the target listed", async ({ page }) => {
  await page.goto(`${BASE}/practice`);
  await expect(page.getByTestId("season")).toHaveCount(0);
  await expect(page.getByTestId("creatures")).toContainText("Boss fights");
  await expect(page.getByTestId("creatures")).toContainText("Segment damage a second");
  await expect(page.getByTestId("creatures")).toContainText("not only to the target listed");
  await noScroll(page);
});
