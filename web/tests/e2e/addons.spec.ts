import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// The addons page (M26-14), on the built app, from the fixture reports in
// web/fixtures/reports/ (demo mode: no live service is reached).

test.use({ storageState: POSIX_KEPT });

test.beforeEach(async ({ page }) => {
  await page.goto("/addons");
});

test("renders under the CSP with noindex, the demo banner, and no horizontal scroll", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (/Content Security Policy|Content-Security-Policy/i.test(msg.text())) errors.push(msg.text());
  });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Addons" })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Addons" })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test("has one table per game folder, with the local page's columns", async ({ page }) => {
  const blocks = page.getByTestId("addons-table-block");
  await expect(blocks).toHaveCount(2);
  await expect(blocks.nth(0)).toHaveAttribute("data-flavor", "_forever_");
  await expect(blocks.nth(1)).toHaveAttribute("data-flavor", "_classic_beta_");
  await expect(blocks.nth(0).getByTestId("addon-row")).toHaveCount(4);
  await expect(blocks.nth(1).getByTestId("addon-row")).toHaveCount(3);
  const headers = blocks.nth(0).locator("thead th");
  await expect(headers).toHaveText(["Name", "Version", "Source", "Status", "Size", "Last changed", "Actions"]);

  const auctionator = page.locator('[data-addon="Auctionator"]');
  await expect(auctionator.locator('[data-label="Version"]')).toHaveText("346");
  await expect(auctionator.locator('[data-label="Size"]')).toHaveText("2.5 KB");
  await expect(auctionator.locator('[data-label="Last changed"]')).toHaveText(/\d{4}$/);
  await expect(auctionator.locator('[data-chip="ok"]')).toHaveText("OK");
});

test("shows status chips, the scan's findings and an available update", async ({ page }) => {
  const beta = page.locator('[data-testid="addons-table-block"][data-flavor="_classic_beta_"]');
  const brawlers = beta.locator('[data-addon="DBM-Brawlers"]');
  await expect(brawlers.locator("[data-chip]")).toHaveText([
    "Missing dependency",
    "Made for another version",
    "1 kind of flag",
  ]);
  await brawlers.getByText("What the scan flagged").click();
  await expect(brawlers.getByTestId("scan-detail")).toContainText("TOC names a missing file: DBM-Brawlers.toc:");
  await expect(beta.locator('[data-addon="Questie"] [data-chip="update"]')).toHaveText("Update available");
  await expect(page.getByTestId("scan-said").first()).toContainText("Scanned: 4 addons, 4 with flags.");
});

test("gives each change as the exact local command, with a Copy button", async ({ page, context, browserName }) => {
  const questie = page.locator('[data-flavor="_forever_"] [data-addon="Questie"]');
  await questie.getByText("Commands", { exact: true }).click();
  const commands = questie.getByTestId("local-command");
  await expect(commands.first()).toBeVisible();
  const texts = await commands.locator("code").allTextContents();
  expect(texts.map((t) => t.replace(/^\$\s*/, ""))).toEqual([
    "uv run wowlab addons disable --character=1/Sandgraal-Rizzen --flavor=_forever_ -- Questie",
    "uv run wowlab addons update --flavor=_forever_ -- Questie",
    "uv run wowlab addons pin --flavor=_forever_ -- Questie",
    expect.stringMatching(
      /^uv run wowlab profile save --subtree=Interface\/AddOns\/Questie --flavor=_forever_ -- addon-forever-Questie-\d{8}-\d{6}$/,
    ),
    "uv run wowlab profile list",
  ]);
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await commands.nth(1).getByRole("button").click();
    await expect(commands.nth(1).getByRole("button")).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "uv run wowlab addons update --flavor=_forever_ -- Questie",
    );
  }
  // The folder's own commands: update all, backup and restore.
  await page.getByText("Commands for every addon in _forever_").click();
  await expect(page.getByTestId("addons-table-block").first().getByTestId("local-command").first()).toContainText(
    "uv run wowlab addons update --all --flavor=_forever_",
  );
});

test("lists the issues with what each means and how to fix it", async ({ page }) => {
  const issues = page.getByTestId("section-issues");
  await expect(issues.getByTestId("issues-summary")).toHaveText([
    "3 of 4 addons are current for this game version; 1 could not be checked.",
    "1 of 3 addons are current for this game version.",
  ]);
  const late = issues.getByTestId("issue-late").first();
  await expect(late.getByRole("heading")).toContainText("Made for another game version");
  await expect(late).toContainText("What it means");
  await expect(late.getByTestId("local-command")).toContainText(
    "uv run wowlab cvar set --flavor=_classic_beta_ -- checkAddonVersion 0",
  );
  const orphans = issues.getByTestId("issue-orphans").first();
  await expect(orphans).toContainText("GodMacro.lua");
  await expect(orphans.getByTestId("local-command").last()).toContainText(
    "uv run wowlab sv remove-orphans --flavor=_forever_",
  );
  await orphans.getByText("Remove GodMacro's saved data").click();
  await expect(orphans.getByText("uv run wowlab sv remove-orphans --addon=GodMacro --flavor=_forever_")).toBeVisible();
});

test("shows update availability from GitHub releases, linked", async ({ page }) => {
  const updates = page.getByTestId("section-updates");
  const available = updates.locator('[data-testid="update-item"][data-state="differs"]');
  await expect(available).toHaveCount(2);
  const link = available.first().getByRole("link", { name: "v12.16.0+v1.1.7" });
  await expect(link).toHaveAttribute(
    "href",
    "https://github.com/Questie/Questie/releases/tag/bundle/v12.16.0%2Bv1.1.7",
  );
  await expect(link).toHaveAttribute("rel", /noopener/);
  await expect(updates).toContainText("GitHub has no public repository by that name");
});

test("shows the errors and resource use panel and the crashes", async ({ page }) => {
  const runtime = page.getByTestId("section-runtime");
  await expect(runtime.getByRole("heading", { name: "Errors and resource use" })).toBeVisible();
  await expect(runtime.getByTestId("error-group").first()).toContainText("WeakAuras");
  await expect(runtime.getByTestId("error-group").first()).toContainText("WeakAuras.lua:123");
  await expect(runtime.getByTestId("usage-row")).toHaveText([/Details/, /WeakAuras/, /WowLab/]);
  await expect(runtime).toContainText("No character's saved data holds addon errors yet");
  const crashes = page.getByTestId("section-crashes");
  await expect(crashes.getByTestId("crash-item")).toHaveCount(2);
  await expect(crashes.getByTestId("crash-item").first()).toContainText("SIGTERM [HANG]: Terminated, process 43169");
  await expect(crashes).toContainText("No Errors folder.");
});

test("never offers a control that writes from the site", async ({ page }) => {
  // Every button on the page copies a command; no form posts anything.
  await expect(page.locator("form")).toHaveCount(0);
  const buttons = await page.locator("main button").allTextContents();
  for (const b of buttons) expect(b).toBe("Copy");
  // Apply on my PC queues a plan only for a signed-in player (M26-16).
  await expect(page.getByTestId("apply-on-pc")).toHaveCount(0);
  await expect(page.getByTestId("local-only")).toContainText("This site never writes to your game folder.");
  await expect(page.getByTestId("local-only")).toContainText("Pick the shell you paste into");
});

test("with no clipboard, Copy selects the command alone, never the prompt", async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("no clipboard")) },
    });
  });
  const questie = page.locator('[data-flavor="_forever_"] [data-addon="Questie"]');
  await questie.getByText("Commands", { exact: true }).click();
  const second = questie.getByTestId("local-command").nth(1);
  for (const [shell, want] of [
    ["posix", "uv run wowlab addons update --flavor=_forever_ -- Questie"],
    ["powershell", "uv run wowlab addons update --flavor=_forever_ '--' Questie"],
  ] as const) {
    await page.getByTestId(`shell-${shell}`).first().check();
    await expect(second).toHaveAttribute("data-shell", shell);
    await second.getByRole("button").click();
    await expect(second.getByRole("status")).toHaveText("Selected: press Ctrl+C or ⌘C");
    const selected = await page.evaluate(() => window.getSelection()?.toString() ?? "");
    expect(selected).toBe(want);
    expect(selected).not.toMatch(/^(PS>|\$)/);
  }
});

test("the shell switch gives every command in its PowerShell form", async ({ page, context, browserName }) => {
  const questie = page.locator('[data-flavor="_forever_"] [data-addon="Questie"]');
  await questie.getByText("Commands", { exact: true }).click();
  const commands = questie.getByTestId("local-command");
  await page.getByTestId("shell-powershell").first().check();
  await expect(commands.first()).toHaveAttribute("data-shell", "powershell");
  const texts = await commands.locator("code").allTextContents();
  expect(texts.map((t) => t.replace(/^PS>\s*/, ""))).toEqual([
    "uv run wowlab addons disable --character=1/Sandgraal-Rizzen --flavor=_forever_ '--' Questie",
    "uv run wowlab addons update --flavor=_forever_ '--' Questie",
    "uv run wowlab addons pin --flavor=_forever_ '--' Questie",
    expect.stringMatching(
      /^uv run wowlab profile save --subtree=Interface\/AddOns\/Questie --flavor=_forever_ '--' addon-forever-Questie-\d{8}-\d{6}$/,
    ),
    "uv run wowlab profile list",
  ]);
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await commands.nth(1).getByRole("button").click();
    await expect(commands.nth(1).getByRole("button")).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "uv run wowlab addons update --flavor=_forever_ '--' Questie",
    );
  }
});
