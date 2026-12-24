import { expect, test, type Page } from "@playwright/test";

// M30-21: his lines where they belong, at both widths, and none where he does
// not speak (docs/SANDGRAAL.md).

async function fits(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test("the front page has his line, signed, and it leads to the story", async ({ page }) => {
  await page.goto("/");
  const line = page.getByTestId("his-line");
  await expect(line).toHaveCount(1);
  await expect(line).toContainText("I died once without a backup. Learn from it.");
  await fits(page);
  await line.getByRole("link", { name: "Sandgraal" }).click();
  await expect(page).toHaveURL(/\/sandgraal$/);
  const story = page.getByTestId("his-story");
  await expect(story).toContainText("Sandgraal died once, and he hadn't backed anything up.");
  await expect(story).toContainText("He says it isn't kindness.");
  await expect(page).toHaveTitle("Sandgraal's story · Battlehoned");
  await expect(page.getByTestId("his-line")).toHaveCount(0);
  await fits(page);
});

test("the footer leads to the story without naming him", async ({ page }) => {
  await page.goto("/privacy");
  const footer = page.getByTestId("site-footer");
  await expect(footer).not.toContainText("Sandgraal");
  await footer.getByRole("link", { name: "The story" }).click();
  await expect(page.getByTestId("his-story")).toBeVisible();
});

test("a page that is not there says so, and then he does", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page.getByTestId("not-found")).toContainText("There is no recap or page at this address.");
  await expect(page.getByTestId("his-line")).toContainText("Nothing here. I know the feeling.");
  await fits(page);
});

const C = "/c/sandgraal-rizzen";

for (const path of ["/privacy", "/me", "/sync", "/backups", `${C}/state`, "/commands", "/addons/merge", "/addons/share"]) {
  test(`he does not speak on ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("his-line")).toHaveCount(0);
  });
}
