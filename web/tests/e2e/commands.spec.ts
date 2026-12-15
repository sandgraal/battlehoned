import { expect, test } from "@playwright/test";

import cli from "../../src/generated/cli.json";

// The Commands page (M27-22) against the built app. No request leaves this
// machine (ADR-0012).
test.beforeEach(async ({ page, baseURL }) => {
  const own = new URL(baseURL ?? "").origin;
  await page.route(
    (url) => url.origin !== own,
    (route) => route.abort(),
  );
});

test("every command is listed and has a page", async ({ page, request }) => {
  await page.goto("/commands");
  await expect(page.getByTestId("command-entry")).toHaveCount(cli.commands.length);
  for (const c of cli.commands) {
    const res = await request.get(`/commands/${c.command.split(" ").join("/")}`);
    expect(res.status(), c.command).toBe(200);
    const html = await res.text();
    expect(html.includes('data-testid="command-form"'), c.command).toBe(c.command_line_only === null);
  }
  expect((await request.get("/commands/no/such")).status()).toBe(404);
});

test("the filter narrows the list", async ({ page }) => {
  await page.goto("/commands");
  await page.getByLabel("Find a command").fill("snap restore");
  await expect(page.getByTestId("command-entry").getByRole("link", { name: "snap restore" })).toBeVisible();
  expect(await page.getByTestId("command-entry").count()).toBeLessThan(10);
});

test("the line follows the fields, in either shell", async ({ page }) => {
  await page.goto("/commands/addons/enable");
  const box = page.getByTestId("command-line");
  await expect(box.locator('[data-refused="true"]')).toContainText("--character is required.");
  await page.locator('[data-field="addon"]').fill("My Addon's");
  await page.locator('[data-field="--character"]').fill("Rizzen");
  const line = box.getByTestId("local-command-text");
  // The first shell is guessed from the browser (Desktop Chrome says Windows).
  await box.getByTestId("shell-posix").check();
  await expect(line).toHaveText("uv run wowlab addons enable --character=Rizzen -- 'My Addon'\\''s'");
  await box.getByTestId("shell-powershell").check();
  await expect(line).toHaveText("uv run wowlab addons enable --character=Rizzen '--' 'My Addon''s'");
});

test("a command-line only command shows its reason", async ({ page }) => {
  await page.goto("/commands/snap/rm");
  await expect(page.getByTestId("command-line-only")).toContainText("Command line only: removing a snapshot");
});

for (const scheme of ["dark", "light"] as const) {
  test(`${scheme}: the pages' text stays inside the window`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    for (const path of ["/commands", "/commands/sv/merge", "/commands/snap/rm"]) {
      await page.goto(path);
      for (const summary of await page.locator("summary").all()) await summary.click();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, path).toBeLessThanOrEqual(1);
    }
  });
}
