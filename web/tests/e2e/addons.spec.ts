import { expect, test, type Page } from "@playwright/test";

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
  await expect(page.getByTestId("more-button")).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId("more-button")).toHaveAttribute("aria-current", "page");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

/** Opens one addon's detail in the game folder shown, on a phone too. */
async function pick(page: Page, name: string, part?: "problems" | "errors" | "commands") {
  await page.locator(`[data-testid="addon-row"][data-addon="${name}"]:visible`).getByRole("button", { name }).first().click();
  const detail = page.locator(`[data-testid="addon-detail"][data-addon="${name}"]:visible`);
  if (part) await detail.getByTestId(`detail-tabs-${part}`).click();
  return detail;
}

const beta = (page: Page) => page.getByTestId("folder-tabs-_classic_beta_").click();
const view = (page: Page, key: string) => page.getByTestId(`addon-views-${key}`).click();

test("lists one game folder's addons at a time, and one addon's detail", async ({ page }) => {
  const blocks = page.getByTestId("addons-table-block");
  await expect(blocks).toHaveCount(2);
  await expect(blocks.nth(0)).toBeVisible();
  await expect(blocks.nth(1)).toBeHidden();
  await expect(blocks.nth(0).getByTestId("addon-row")).toHaveCount(4);
  await expect(blocks.nth(1).getByTestId("addon-row")).toHaveCount(3);

  await expect(page.locator('[data-testid="addon-row"][data-addon="Auctionator"] [data-chip="ok"]')).toHaveText("OK");
  const auctionator = await pick(page, "Auctionator");
  await expect(auctionator.getByTestId("detail-overview")).toContainText("346");
  await expect(auctionator.getByTestId("detail-overview")).toContainText("2.5 KB");
});

test("links each addon to where it comes from, GitHub first", async ({ page }) => {
  await beta(page);
  const questie = await pick(page, "Questie");
  const links = questie.getByTestId("source-links").getByRole("link");
  await expect(links.first()).toHaveAttribute("data-site", "github");
  await expect(links.first()).toHaveAttribute("href", "https://github.com/Questie/Questie");
});

test("finds addons, and shows what is wrong with one", async ({ page }) => {
  await beta(page);
  await page.locator('[data-testid="addon-find"]:visible').fill("brawl");
  const rows = page.locator('[data-testid="addon-row"]:visible');
  await expect(rows).toHaveCount(1);
  await expect(rows.locator("[data-chip]")).toHaveText(["Missing dependency", "Made for another version", "1 kind of flag"]);
  const brawlers = await pick(page, "DBM-Brawlers", "problems");
  await expect(brawlers.getByTestId("scan-detail")).toContainText("TOC names a missing file: DBM-Brawlers.toc:");
});

test("filters to the addons with an update", async ({ page }) => {
  await beta(page);
  await page.locator('[data-testid="addon-filter-updates"]:visible').click();
  await expect(page.locator('[data-testid="addon-row"]:visible [data-chip="update"]').first()).toHaveText("Update available");
});

test("gives each change as the exact local command, with a Copy button", async ({ page, context, browserName }) => {
  const questie = await pick(page, "Questie", "commands");
  const commands = questie.getByTestId("local-command");
  await expect(commands.first()).toBeVisible();
  const texts = await commands.locator("code").allTextContents();
  expect(texts.map((t) => t.replace(/^\$\s*/, ""))).toEqual([
    "battlehoned addons disable --character=1/Sandgraal-Rizzen --flavor=_forever_ -- Questie",
    "battlehoned addons update --flavor=_forever_ -- Questie",
    "battlehoned addons pin --flavor=_forever_ -- Questie",
    expect.stringMatching(
      /^battlehoned profile save --subtree=Interface\/AddOns\/Questie --flavor=_forever_ -- addon-forever-Questie-\d{8}-\d{6}$/,
    ),
    "battlehoned profile list",
  ]);
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await commands.nth(1).getByRole("button").click();
    await expect(commands.nth(1).getByRole("button")).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "battlehoned addons update --flavor=_forever_ -- Questie",
    );
  }
});

test("keeps the folder's own commands: update all, backup and restore", async ({ page }) => {
  const summary = page.getByText("Commands for every addon in _forever_");
  await summary.click();
  await expect(page.locator("details", { has: summary }).getByTestId("local-command").first()).toContainText(
    "battlehoned addons update --all --flavor=_forever_",
  );
});

test("lists the issues with what each means and how to fix it", async ({ page }) => {
  await view(page, "issues");
  const issues = page.getByTestId("section-issues");
  await expect(issues.getByTestId("issues-summary").first()).toHaveText(
    "3 of 4 addons are current for this game version; 1 could not be checked.",
  );
  await beta(page);
  await expect(issues.getByTestId("issues-summary").nth(1)).toHaveText("1 of 3 addons are current for this game version.");
  const late = issues.getByTestId("issue-late").first();
  await expect(late.getByRole("heading")).toContainText("Made for another game version");
  await expect(late).toContainText("What it means");
  await expect(late.getByTestId("local-command")).toContainText(
    "battlehoned cvar set --flavor=_classic_beta_ -- checkAddonVersion 0",
  );
  await page.getByTestId("folder-tabs-_forever_").click();
  const orphans = issues.getByTestId("issue-orphans").first();
  await expect(orphans).toContainText("GodMacro.lua");
  await expect(orphans.getByTestId("local-command").last()).toContainText(
    "battlehoned sv remove-orphans --flavor=_forever_",
  );
  await orphans.getByText("Remove GodMacro's saved data").click();
  await expect(orphans.getByText("battlehoned sv remove-orphans --addon=GodMacro --flavor=_forever_")).toBeVisible();
});

test("shows update availability from GitHub releases, linked", async ({ page }) => {
  await view(page, "updates");
  await beta(page);
  const updates = page.getByTestId("section-updates");
  const available = updates.locator('[data-testid="update-item"][data-state="differs"]');
  await expect(available).toHaveCount(2);
  await page.getByTestId("folder-tabs-_forever_").click();
  const link = available.first().getByRole("link", { name: "v12.16.0+v1.1.7" });
  await expect(link).toHaveAttribute(
    "href",
    "https://github.com/Questie/Questie/releases/tag/bundle/v12.16.0%2Bv1.1.7",
  );
  await expect(link).toHaveAttribute("rel", /noopener/);
  await expect(updates).toContainText("GitHub has no public repository by that name");
});

test("shows the errors and resource use panel and the crashes", async ({ page }) => {
  await view(page, "runtime");
  const runtime = page.getByTestId("section-runtime");
  await expect(runtime.getByRole("heading", { name: "Errors and resource use" })).toBeVisible();
  await expect(runtime.getByTestId("error-group").first()).toContainText("WeakAuras");
  await expect(runtime.getByTestId("error-group").first()).toContainText("WeakAuras.lua:123");
  await expect(runtime.getByTestId("usage-row")).toHaveText([/Details/, /WeakAuras/, /WowLab/]);
  await beta(page);
  await expect(runtime).toContainText("No character's saved data holds addon errors yet");
  await page.getByTestId("folder-tabs-_forever_").click();
  await view(page, "crashes");
  const crashes = page.getByTestId("section-crashes");
  await expect(crashes.getByTestId("crash-item")).toHaveCount(2);
  await expect(crashes.getByTestId("crash-item").first()).toContainText("SIGTERM [HANG]: Terminated, process 43169");
  await beta(page);
  await expect(crashes).toContainText("No Errors folder.");
});

test("never offers a control that writes from the site", async ({ page }) => {
  // Every button on the page copies a command; no form posts anything.
  await expect(page.locator("form")).toHaveCount(0);
  // The other buttons only switch what is shown.
  for (const id of ["update-now", "update-these", "update-all"]) await expect(page.getByTestId(id)).toHaveCount(0);
  // Apply on my PC queues a plan only for a signed-in player (M26-16).
  await expect(page.getByTestId("apply-on-pc")).toHaveCount(0);
  await expect(page.getByTestId("local-only")).toContainText("This site never writes to your game folder.");
  await page.getByTestId("local-only").locator("summary").click();
  await expect(page.getByTestId("local-only")).toContainText("Pick the shell you paste into");
});

test("with no clipboard, Copy selects the command alone, never the prompt", async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("no clipboard")) },
    });
  });
  await page.getByTestId("local-only").locator("summary").click();
  const questie = await pick(page, "Questie", "commands");
  const second = questie.getByTestId("local-command").nth(1);
  for (const [shell, want] of [
    ["posix", "battlehoned addons update --flavor=_forever_ -- Questie"],
    ["powershell", "battlehoned addons update --flavor=_forever_ '--' Questie"],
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
  await page.getByTestId("local-only").locator("summary").click();
  const questie = await pick(page, "Questie", "commands");
  const commands = questie.getByTestId("local-command");
  await page.getByTestId("shell-powershell").first().check();
  await expect(commands.first()).toHaveAttribute("data-shell", "powershell");
  const texts = await commands.locator("code").allTextContents();
  expect(texts.map((t) => t.replace(/^PS>\s*/, ""))).toEqual([
    "battlehoned addons disable --character=1/Sandgraal-Rizzen --flavor=_forever_ '--' Questie",
    "battlehoned addons update --flavor=_forever_ '--' Questie",
    "battlehoned addons pin --flavor=_forever_ '--' Questie",
    expect.stringMatching(
      /^battlehoned profile save --subtree=Interface\/AddOns\/Questie --flavor=_forever_ '--' addon-forever-Questie-\d{8}-\d{6}$/,
    ),
    "battlehoned profile list",
  ]);
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await commands.nth(1).getByRole("button").click();
    await expect(commands.nth(1).getByRole("button")).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "battlehoned addons update --flavor=_forever_ '--' Questie",
    );
  }
});
