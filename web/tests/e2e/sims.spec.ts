import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// The sims and assistant panels of a character's page (M27-13), in demo mode.

test.use({ storageState: POSIX_KEPT });

const ID = "sandgraal-rizzen";

test.beforeEach(async ({ page, baseURL }) => {
  const own = new URL(baseURL ?? "").origin;
  await page.route(
    (url) => url.origin !== own,
    (route) => route.abort(),
  );
});

async function drop(page: import("@playwright/test").Page, name: string, text: string) {
  await page.getByTestId("proposal-file").setInputFiles({ name, mimeType: "application/toml", buffer: Buffer.from(text) });
}

const openAssistant = (page: import("@playwright/test").Page) =>
  page.getByTestId("more-assistant").locator("summary").first().click();

test("WoWSims: the export to copy and the link", async ({ page }) => {
  await page.goto(`/c/${ID}/simc`);
  await expect(page.getByTestId("sim-copy")).toHaveText("Copy for WoWSims");
  await expect(page.getByTestId("sim-open")).toHaveAttribute("href", /^https:\/\/www\.wowsims\.com\/forever\//);
  await expect(page.getByTestId("sim-left-out")).toContainText("talents");
});

test("a bad proposal shows each problem", async ({ page }) => {
  await page.goto(`/c/${ID}`);
  await openAssistant(page);
  await expect(page.getByTestId("advise-copy")).toBeVisible();
  await drop(page, "bad.toml", 'character = "Sandgraal-Rizzen"\n[[change]]\nop = "bind"\nkey = "q"\ncommand = "JUMP"\n[[change]]\nop = "run"\n');
  const problems = page.getByTestId("proposal-problems").locator("li");
  await expect(problems).toHaveCount(2);
  await expect(page.getByTestId("proposal-good")).toHaveCount(0);
});

test("a good proposal lists its changes and how to apply it, on a narrow screen too", async ({ page }) => {
  await page.goto(`/c/${ID}`);
  await openAssistant(page);
  await drop(
    page,
    "swap.toml",
    'character = "Sandgraal-Rizzen"\n[[change]]\nop = "bind"\nkey = "Q"\ncommand = "MULTIACTIONBAR1BUTTON3"\n',
  );
  await expect(page.getByTestId("proposal-changes")).toContainText("Bind Q to MULTIACTIONBAR1BUTTON3");
  await expect(page.locator("#assistant").getByTestId("local-command-text")).toContainText(
    "uv run wowlab binds coach --apply swap.toml --character 1/Sandgraal-Rizzen",
  );
  // No session in demo mode, so nothing can be queued from here.
  await expect(page.getByTestId("apply-on-pc")).toHaveCount(0);
  // No field takes a path: the only input is the browser's file picker.
  await expect(page.locator("#assistant input:not([type=file]):not([type=radio])")).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("with nothing synced, each panel names its command", async ({ page }) => {
  for (const [path, panel, command] of [
    ["/simc", "#wowsims", "uv run wowlab char sim-export"],
    ["", "#assistant", "uv run wowlab char advise"],
  ] as const) {
    await page.goto(`/c/sandgraal-rizzen-first-sync${path}`);
    await expect(page.locator(panel).getByTestId("empty-report").getByTestId("local-command-text").first()).toHaveText(command);
  }
});
