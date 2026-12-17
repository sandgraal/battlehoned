import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// My characters (M27-04), on the demo: the two real saves and one constructed
// listing. Blizzard's icons are answered here, so no test reaches the host.

test.use({ storageState: POSIX_KEPT });

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("https://render.worldofwarcraft.com/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL }),
  );
  await page.goto("/characters");
});

test("a card for each synced character, with its icons, level and item level", async ({ page }) => {
  const cards = page.getByTestId("roster-card");
  await expect(cards).toHaveCount(2);
  const first = cards.first();
  await expect(first.getByTestId("roster-level")).toHaveText("30");
  await expect(first.getByTestId("roster-ilvl")).toHaveText("28.1");
  for (const [kind, name] of [["class", "Warlock"], ["race", "Undead"], ["spec", "Affliction"]] as const) {
    await expect(first.getByTestId(`roster-${kind}`)).toHaveText(name);
    await expect(first.getByTestId(`roster-${kind}`).locator("img")).toHaveAttribute(
      "src",
      /^https:\/\/render\.worldofwarcraft\.com\/us\/icons\/56\/[a-z0-9_]+\.jpg$/,
    );
  }
  await expect(first.getByTestId("synced-at")).toContainText("Synced");
});

test("the gains are char history's last save against the one before", async ({ page }) => {
  const cards = page.getByTestId("roster-card");
  const gains = cards.first().getByTestId("roster-gains");
  await expect(gains).toContainText("Level: 13 → 30");
  await expect(gains).toContainText("Item level: 8.2 → 28.1");
  await expect(cards.nth(1).getByTestId("roster-gains")).toContainText("nothing to compare yet");
});

test("the lab-addon install is the local command until the site can queue it", async ({ page }) => {
  const advanced = page.getByTestId("roster-advanced");
  await expect(advanced.getByTestId("local-command-text")).toBeHidden();
  await advanced.locator("summary").click();
  await expect(advanced.getByTestId("local-command-text")).toHaveText(/uv run wowlab addon install lab$/);
  await expect(advanced.getByTestId("apply-on-pc")).toHaveCount(0);
  await expect(page.getByTestId("roster-card").first()).not.toContainText("lab-addon");
});

test("a link to the lab-addon opens the Advanced section", async ({ page }) => {
  await page.goto("/c/sandgraal-rizzen");
  await page.getByText("How to make the model").click();
  await page.getByTestId("model-panel").getByTestId("lab-addon-link").getByRole("link", { name: "How to install it" }).click();
  await expect(page).toHaveURL(/\/characters#lab-addon$/);
  await expect(page.getByTestId("roster-advanced").getByTestId("local-command-text")).toBeVisible();
});

test("a listed character not synced yet leads to the setup steps", async ({ page }) => {
  const listed = page.getByTestId("roster-listed");
  await expect(listed).toContainText("Constructed Example");
  await listed.getByRole("link", { name: /Set up your computer/ }).click();
  await expect(page).toHaveURL(/\/me$/);
});

test("the card leads to the character, and nothing overflows", async ({ page }) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.getByTestId("roster-card").first().getByRole("link", { name: "Sandgraal" }).click();
  await expect(page).toHaveURL(/\/c\/sandgraal-rizzen$/);
});

test("the How to install it link on this same page opens the Advanced section, every time", async ({ page }) => {
  const advanced = page.getByTestId("roster-advanced");
  const command = advanced.getByTestId("local-command-text");
  const link = page.getByTestId("roster-listed").getByRole("link", { name: "How to install it" });
  // Hydrated: the link moves without loading the page again.
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    (window as { kept?: boolean }).kept = true;
  });
  await link.click();
  await expect(page).toHaveURL(/\/characters#lab-addon$/);
  await expect(command).toBeVisible();
  // Closed again with the address unchanged: the link still opens it.
  await advanced.locator("summary").click();
  await expect(command).toBeHidden();
  await link.click();
  await expect(command).toBeVisible();
  expect(await page.evaluate(() => (window as { kept?: boolean }).kept)).toBe(true);
});
