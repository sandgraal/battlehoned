import { expect, test } from "@playwright/test";

// `/sync` in the demo (M27-15): made-up computers and sends, the commands that
// are run on the player's computer, and the synced setup check.

test("shows the computers, what they sent, the commands and the setup check", async ({ page }) => {
  const res = await page.goto("/sync");
  expect(res?.status()).toBe(200);
  expect(res?.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByTestId("devices").locator("tbody tr")).toHaveCount(2);
  await expect(page.getByTestId("sync-log")).toContainText("3 matches, 1 character");
  await expect(page.getByTestId("settings-commands")).toContainText("battlehoned sync pause");
  await expect(page.getByTestId("settings-commands")).toContainText("battlehoned sync scopes");
  await expect(page.getByTestId("doctor")).toContainText("Game folders: _forever_");
  // The demo has an `mcp log` fixture only once M27-03 adds it.
  await expect(page.getByRole("region", { name: "What your Claude Code asked for" })).toContainText(/mcp log|Tool/);
  await expect(page.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  expect(await page.content()).not.toMatch(/wld_|token_hash/);
});

test("stays inside the window", async ({ page }) => {
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/sync");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${width}px`).toBeLessThanOrEqual(1);
  }
});

test("removing a computer is not offered without a database", async ({ request }) => {
  const res = await request.post("/sync/revoke", { data: { id: "00000000-0000-4000-8000-000000000001" } });
  expect(res.status()).toBe(503);
});
