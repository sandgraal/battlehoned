import { expect, test } from "@playwright/test";

// The site's one search (M28-08), on the built app in demo mode: no Blizzard
// client, nobody signed in.

test("the header opens the search, and Look up and Items are gone from the tabs", async ({ page }) => {
  await page.goto("/characters");
  const tabs = page.getByRole("navigation", { name: "Characters & gear pages" });
  await expect(tabs.getByRole("link", { name: "Look up" })).toHaveCount(0);
  await expect(tabs.getByRole("link", { name: "Items" })).toHaveCount(0);
  await page.getByTestId("search-link").click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByTestId("search-input")).toBeFocused();
});

test("the slash key opens the search", async ({ page }) => {
  await page.goto("/backups");
  await expect(page.getByTestId("take-backup")).toBeVisible();
  await expect(async () => {
    await page.keyboard.press("/");
    await expect(page).toHaveURL(/\/search$/, { timeout: 1000 });
  }).toPass();
});

test("the player's own things appear as they type, and an addon opens on its page", async ({ page }) => {
  await page.goto("/search");
  await page.getByTestId("search-input").fill("questie");
  const addons = page.locator('[data-testid="search-group"][data-group="Addons"]');
  await expect(addons.getByTestId("search-hit").first()).toContainText("Questie");
  await addons.getByTestId("search-hit").first().click();
  await expect(page).toHaveURL(/\/addons\?folder=_forever_&addon=Questie$/);
  await expect(page.locator('[data-testid="addon-detail"][data-addon="Questie"]:visible')).toBeVisible();
});

test("two names ask for the character and the item, and say when Blizzard is not set up", async ({ page }) => {
  await page.goto("/search?q=Sandgraal%20Rizzen");
  await expect(page.getByTestId("lookup-not-configured")).toContainText("not configured");
  await expect(page.getByTestId("items-not-configured")).toBeVisible();
  for (const q of ["Sandgraal-Rizzen", "Sandgraal%20%20Rizzen"]) {
    await page.goto(`/search?q=${q}&type=character`);
    await expect(page.getByTestId("search-character").getByTestId("lookup-not-configured")).toBeVisible();
    await expect(page.getByTestId("search-invalid")).toHaveCount(0);
  }
  await page.goto("/search?q=Sand1&type=character");
  await expect(page.getByTestId("search-invalid")).toContainText("both");
  await expect(page.getByTestId("search-character")).toHaveCount(0);
});
