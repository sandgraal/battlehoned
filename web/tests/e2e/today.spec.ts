import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// The character page's Today slots (M27-09). The server's Blizzard client is
// unusable (playwright.config.ts), so the button asks no live service.

test.use({ storageState: POSIX_KEPT });

const ID = "sandgraal-rizzen";

test("the note, its commands and the kept panel", async ({ page }) => {
  await page.goto(`/c/${ID}`);
  await page.getByTestId("more-today").locator("summary").first().click();
  const panel = page.getByRole("region", { name: "Note and links" });
  await expect(panel.getByTestId("slot-note")).toContainText("Level 30 now");
  await expect(panel.getByTestId("no-saved-links")).toBeVisible();
  await expect(panel.getByTestId("apply-on-pc")).toHaveCount(0);
  // The section's commands are in one block, closed until asked for.
  const terminal = panel.getByTestId("in-terminal");
  await expect(terminal).toHaveCount(1);
  const commands = terminal.getByTestId("local-command-text");
  await expect(commands.first()).toBeHidden();
  await terminal.locator("summary").click();
  await expect(commands.first()).toContainText("battlehoned char note clear");

  await panel.getByLabel("Your note for this character").fill("Buy boots");
  await expect(commands.filter({ hasText: "note set" })).toContainText("-- 'Buy boots'");
  await panel.getByLabel("Your note for this character").fill("Buy boots\nthen wrists");
  await expect(panel.getByTestId("note-lines")).toBeVisible();
  await panel.getByRole("button", { name: "Join into one line" }).click();
  await expect(commands.filter({ hasText: "note set" })).toContainText("-- 'Buy boots then wrists'");
  await panel.getByLabel(/An address to keep/).fill("https://example.invalid/p");
  await expect(commands.filter({ hasText: "battlehoned char link set" })).toHaveCount(1);

  await expect(page.getByRole("region", { name: "Kept only in a backup" })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test("fetching from Blizzard with no client says so", async ({ page }) => {
  await page.goto(`/c/${ID}`);
  await page.getByTestId("more-bnet").locator("summary").first().click();
  await page.getByRole("button", { name: "Fetch from Blizzard and compare gear" }).click();
  await expect(page.getByTestId("compare-error")).toContainText("not configured");
});
