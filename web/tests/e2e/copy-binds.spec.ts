import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// Copy from another character (M27-14) on the built app, in the demo: the real
// level 30 save's `char binds` against the constructed example
// (web/fixtures/copybinds/). No test reaches a live service.

test.use({ storageState: POSIX_KEPT });

test("picking a character shows the diff and the macro texts, and adds them to the changes", async ({ page }) => {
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

  await source.getByTestId("copy-keys-add").click();
  await expect(page.getByTestId("change")).toHaveCount(4);
  await source.getByTestId("copy-macro-add").click();
  await source.getByTestId("copy-macro-add").click();
  await source.getByTestId("copy-keys-add").click();
  // Pressing again adds nothing twice.
  await expect(page.getByTestId("change")).toHaveCount(5);
  await expect(page.getByTestId("change-list")).toContainText("Bind I to ITEMTREE_OPEN");
  await expect(page.getByTestId("command-apply")).toHaveText(
    "uv run wowlab binds coach --apply Sandgraal-Rizzen-keybinds.toml --character 1/Sandgraal-Rizzen",
  );
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("proposal-download").click()]);
  const text = readFileSync(await download.path(), "utf8");
  expect(text).toContain('[[change]]\nop = "bind"\nkey = "I"\ncommand = "ITEMTREE_OPEN"');
  expect(text).toContain('op = "macro add"');
  expect(text).toContain("@focus");

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

test("a character with no synced keys is told what to run", async ({ page }) => {
  await page.route("https://wow.zamimg.com/**", (route) => route.abort());
  await page.goto("/c/constructed-keybinds/keybinds");
  await expect(page.locator("#copy-from").getByTestId("empty-report")).toContainText("uv run wowlab char binds");
});
