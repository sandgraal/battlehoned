import { expect, test } from "@playwright/test";

// The opponent book (M27-07): private to the player, so its names are on this
// page and on no public route, card image or API answer.

const PAGE = "/c/sandgraal-rizzen/opponents";
const NAMES = ["Grimfang", "Vexmoor", "Duskmantle", "Kelzarra", "Sallowby", "Mournhollow", "Brakkus", "Rotgut"];

test("lists each opponent with the record and the totals of char pvp", async ({ page }) => {
  const res = await page.goto(PAGE);
  expect(res?.status()).toBe(200);
  expect(res?.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByTestId("private-note")).toBeVisible();
  const rows = page.getByTestId("opponent");
  await expect(rows).toHaveCount(9);
  await expect(rows.filter({ hasText: "Grimfang-DemoRealm" })).toContainText("Warrior");
  await expect(rows.filter({ hasText: "Grimfang-DemoRealm" })).toContainText("Ashenvale");
  await expect(page.getByTestId("world-kills")).toHaveText("2");
  await expect(page.getByTestId("world-deaths")).toHaveText("2");
  await expect(page.getByTestId("battleground-kills")).toHaveText("23");
  await expect(page.getByTestId("battleground-deaths")).toHaveText("13");
  await expect(page.getByTestId("by-class")).toContainText("Rogue");
  await expect(page.getByTestId("by-place")).toContainText("Warsong Gulch");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test("a character with nothing synced shows why, and no name", async ({ page }) => {
  await page.goto("/c/sandgraal-rizzen-13/opponents");
  await expect(page.getByTestId("no-opponents")).toBeVisible();
  await expect(page.getByTestId("pvp-no-record")).toContainText("no crew database");
});

test("a character that does not exist is a 404", async ({ request }) => {
  expect((await request.get("/c/nobody/opponents")).status()).toBe(404);
});

test("no public route, card image or API answer names an opponent", async ({ request }) => {
  const recaps = ["demo-wsg-0007", "demo-wsg-0006"];
  const open = ["/", "/r/nothing", "/api/shell", ...recaps.map((id) => `/r/${id}`)];
  for (const path of open) {
    const body = await (await request.get(path)).text();
    for (const name of NAMES) expect(body, `${path}: ${name}`).not.toContain(name);
  }
  // The card is drawn from the public recap; it is checked as data in the unit tests.
  const recap = await (await request.get("/r/demo-wsg-0006")).text();
  const image = /property="og:image" content="([^"]+)"/.exec(recap)?.[1];
  expect(image).toBeTruthy();
  const url = new URL(image ?? "");
  const card = await request.get(url.pathname + url.search);
  expect(card.status()).toBe(200);
  const bytes = (await card.body()).toString("latin1");
  for (const name of NAMES) expect(bytes).not.toContain(name);
});
