import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// Copy from another character (M27-14) on the built app, in the demo: the real
// level 30 save's `char binds` against the constructed example
// (web/fixtures/copybinds/). No test reaches a live service.

test.use({ storageState: POSIX_KEPT });

test("picking a character shows the diff, the macro texts and the proposals", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (msg) => {
    if (/Content Security Policy|Content-Security-Policy/i.test(msg.text())) problems.push(msg.text());
  });
  page.on("pageerror", (err) => problems.push(err.message));
  await page.route("https://wow.zamimg.com/**", (route) => route.abort());
  await page.goto("/c/sandgraal-rizzen/keybinds");

  const source = page.getByTestId("copy-source-constructed-example");
  await expect(source.getByTestId("copy-table")).toBeHidden();
  await source.locator("summary").first().click();
  await expect(source.getByTestId("copy-row")).toHaveCount(4);
  await expect(source.getByTestId("copy-macro-body").first()).toContainText("@focus");

  const offer = source.getByTestId("copy-keys-offer");
  await expect(offer).toContainText("wowlab binds coach --apply Sandgraal-Rizzen-copied-keys.toml");
  const [download] = await Promise.all([page.waitForEvent("download"), offer.getByTestId("copy-download").click()]);
  expect(download.suggestedFilename()).toBe("Sandgraal-Rizzen-copied-keys.toml");
  expect(readFileSync(await download.path(), "utf8")).toContain('command = "ITEMTREE_OPEN"');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

test("a character with no synced keys is told what to run", async ({ page }) => {
  await page.route("https://wow.zamimg.com/**", (route) => route.abort());
  await page.goto("/c/constructed-keybinds/keybinds");
  await expect(page.locator("#copy-from").getByTestId("empty-report")).toContainText("wowlab char binds");
});
