import { expect, test, type Page } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// Practice, desired state, economy and backups (M26-15) on the built app,
// rendering from report rows in M26-11's shape: web/fixtures/practice/ (real
// CLI output on a sandbox copy of the captured install; the Auctionator file
// behind the prices is constructed) and M26-11's web/fixtures/reports/, and
// the constructed hostile and damaged rows. No test reaches a live service
// (ADR-0012); the CSP would refuse one anyway.

test.use({ storageState: POSIX_KEPT });

const SHOTS = process.env.M26_15_SHOTS ?? "";

function watch(page: Page) {
  const problems: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" || /Content Security Policy/i.test(msg.text())) problems.push(msg.text());
  });
  page.on("pageerror", (err) => problems.push(err.message));
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (u.hostname !== "127.0.0.1") problems.push(`request to ${u.hostname}`);
  });
  return problems;
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

/** The commands are in closed "In a terminal" blocks (M31-04): open them to use them. */
async function openTerminals(page: Page) {
  for (const t of await page.getByTestId("in-terminal").all()) await t.evaluate((d) => ((d as HTMLDetailsElement).open = true));
}

async function shot(page: Page, name: string, project: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/m26-15-${name}-${project}.png`, fullPage: true });
}

test("practice: trends as charts and goals", async ({ page }, info) => {
  const problems = watch(page);
  const res = await page.goto("/c/sandgraal-rizzen/practice");
  expect(res?.status()).toBe(200);
  expect(res?.headers()["x-robots-tag"]).toContain("noindex");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Practice");
  await expect(page.getByTestId("private-note")).toContainText("Only you see this page");
  await expect(page.getByTestId("synced-log-practice-trends").first()).toBeVisible();

  // One chart per goal, each an image named in words, with a goal line.
  const charts = page.locator("[data-testid^='trend-m']:not([data-testid$='-goal'])");
  await expect(charts).toHaveCount(3);
  const busy = page.getByTestId("trend-m0");
  await expect(busy.getByRole("img")).toHaveAccessibleName(
    "Busy casting or on the global cooldown over 4 sessions: 61% first, 45% last; goal at least 60%.",
  );
  await expect(page.getByTestId("trend-m0-goal")).toHaveCount(1);
  await expect(busy.locator("circle")).toHaveCount(4);

  // The numbers are in a table too.
  const table = page.getByTestId("trends-table");
  await expect(table.locator("tbody tr")).toHaveCount(4);
  await expect(table).toContainText("dummy warm-up");
  await expect(table).toContainText("15.6");

  const goals = page.getByTestId("goals");
  await expect(goals.locator("li")).toHaveCount(3);
  await expect(goals).toContainText("Damage a second: at least 12.0 a second");

  await expectNoHorizontalScroll(page);
  await shot(page, "practice", info.project.name);
  expect(problems).toEqual([]);
});

test("practice: not synced, M26-11's empty report and a damaged one", async ({ page }) => {
  await page.goto("/c/sandgraal-rizzen-first-sync/practice");
  await expect(page.getByTestId("not-synced-log-practice-trends").first()).toContainText("Your computer has not sent");
  await page.goto("/c/sandgraal-rizzen-13/practice");
  await expect(page.getByTestId("trends-empty")).toContainText("No kept sessions yet");
  await expect(page.getByTestId("goals-empty")).toBeVisible();
  await page.goto("/c/constructed-damaged/practice");
  await expect(page.getByTestId("not-synced-log-practice-trends").first()).toContainText("could not be read");
  expect((await page.goto("/c/nobody-here/practice"))?.status()).toBe(404);
});

test("desired state: every drifted setting, read only", async ({ page }, info) => {
  const problems = watch(page);
  await page.goto("/c/sandgraal-rizzen/state");
  await expect(page.getByTestId("state-status")).toContainText("Settings check: 5 settings differ");
  const file = page.getByTestId("state-file");
  await expect(file).toContainText("Sandgraal-Rizzen");
  await expect(file.locator("li")).toHaveCount(6); // five drifts and one note
  await expect(file).toContainText("character key E is “NONE”, the file wants “MULTIACTIONBAR1BUTTON3”");
  await expect(page.locator("form, button[type=submit], input")).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  await shot(page, "state", info.project.name);
  expect(problems).toEqual([]);

  await page.goto("/c/sandgraal-rizzen-13/state");
  await expect(page.getByTestId("state-status")).toContainText("Settings check: nothing saved to compare with yet");
});

test("economy: price history with sparklines and the sudden moves", async ({ page }, info) => {
  const problems = watch(page);
  await page.goto("/economy");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Economy");
  const moves = page.getByTestId("market-moves");
  await expect(moves.locator("li")).toHaveCount(3);
  await expect(moves).toContainText("item 2592");
  await expect(moves).toContainText("down");
  const items = page.getByTestId("price-item");
  await expect(items).toHaveCount(3);
  const spark = page.getByTestId("spark-0");
  await expect(spark).toHaveAttribute("role", "img");
  await expect(spark).toHaveAccessibleName(/^item 2592, lowest price over 15 days: 4s 10c first, 1s 80c last/);
  await expect(spark.locator(".spark-move")).toHaveCount(1);
  await items.first().getByText("Every day").click();
  await expect(items.first().locator("tbody tr")).toHaveCount(15);
  await expectNoHorizontalScroll(page);
  await shot(page, "economy", info.project.name);
  expect(problems).toEqual([]);
});

test("backups: every snapshot, newest first, with the command that restores it", async ({ page, context }, info) => {
  const problems = watch(page);
  await page.goto("/backups");
  const snaps = page.getByTestId("snapshot");
  await expect(snaps).toHaveCount(3);
  await expect(snaps.nth(2)).toContainText("before the keybind layout");
  await expect(page.getByTestId("restore-2")).toHaveText("battlehoned snap restore -- 20261214T070233.343067Z-d08d8161");
  await expect(page.getByTestId("store")).toContainText("has not changed anything in your game yet");
  // Apply on my PC queues a plan only for a signed-in player (M26-16).
  await expect(page.locator('[data-testid^="apply-profile-"]')).toHaveCount(0);
  if (info.project.name === "desktop") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openTerminals(page);
    await page.getByTestId("copy-restore-2").click();
    await expect(page.getByTestId("copy-restore-2")).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "battlehoned snap restore -- 20261214T070233.343067Z-d08d8161",
    );
  }
  await expectNoHorizontalScroll(page);
  await shot(page, "backups", info.project.name);
  expect(problems).toEqual([]);
});

test("backups: the shell switch rewrites the commands for PowerShell, copies that form and keeps the choice", async ({
  page,
  context,
}, info) => {
  const problems = watch(page);
  await page.goto("/backups");
  const restore = page.getByTestId("restore-2");
  await expect(restore).toHaveText("battlehoned snap restore -- 20261214T070233.343067Z-d08d8161");
  await openTerminals(page);
  await page.getByTestId("shell-powershell").first().check();
  await expect(restore).toHaveText("battlehoned snap restore '--' '20261214T070233.343067Z-d08d8161'");
  await expect(restore).toHaveAttribute("data-shell", "powershell");
  expect(await page.evaluate(() => localStorage.getItem("battlehoned-shell"))).toBe("powershell");
  if (info.project.name === "desktop") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByTestId("copy-restore-2").click();
    await expect(page.getByTestId("copy-restore-2")).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "battlehoned snap restore '--' '20261214T070233.343067Z-d08d8161'",
    );
  }
  // Kept in this browser only: a reload shows the same form, and no cookie holds it.
  await page.reload();
  await openTerminals(page);
  await expect(restore).toHaveText("battlehoned snap restore '--' '20261214T070233.343067Z-d08d8161'");
  await expect(page.getByTestId("shell-powershell").first()).toBeChecked();
  expect(await context.cookies()).toEqual([]);
  await page.getByTestId("shell-posix").first().check();
  await expect(restore).toHaveText("battlehoned snap restore -- 20261214T070233.343067Z-d08d8161");
  if (info.project.name === "desktop") {
    await page.getByTestId("copy-restore-2").click();
    await expect(page.getByTestId("copy-restore-2")).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "battlehoned snap restore -- 20261214T070233.343067Z-d08d8161",
    );
  }
  expect(problems).toEqual([]);
});

test.describe("with no choice kept", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("backups: the shell is guessed from the browser's system", async ({ page }, info) => {
    await page.goto("/backups");
    // The "desktop" project emulates Chrome on Windows; "phone" is Android.
    const ps = info.project.name === "desktop";
    await expect(page.getByTestId(ps ? "shell-powershell" : "shell-posix").first()).toBeChecked();
    await expect(page.getByTestId("restore-2")).toHaveText(
      ps
        ? "battlehoned snap restore '--' '20261214T070233.343067Z-d08d8161'"
        : "battlehoned snap restore -- 20261214T070233.343067Z-d08d8161",
    );
    expect(await page.evaluate(() => localStorage.getItem("battlehoned-shell"))).toBeNull();
  });
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("backups: the POSIX form, and the switch disabled", async ({ page }) => {
    await page.goto("/backups");
    await expect(page.getByTestId("restore-2")).toHaveText("battlehoned snap restore -- 20261214T070233.343067Z-d08d8161");
    await expect(page.getByTestId("shell-posix").first()).toBeChecked();
    await expect(page.getByTestId("shell-powershell").first()).toBeDisabled();
  });
});

test("hostile text is shown as codes on the character's pages", async ({ page }) => {
  const problems = watch(page);
  for (const path of ["/c/constructed-hostile-text/practice", "/c/constructed-hostile-text/state"]) {
    await page.goto(path);
    const text = await page.locator("main").innerText();
    expect(text).toContain("⟨U+202E⟩");
    expect(text).not.toMatch(/[\u202e\u0007]/);
  }
  await expect(page.getByTestId("state-error")).toContainText("could not read");
  expect(problems).toEqual([]);
});

test("the character page links to its practice and desired state", async ({ page }) => {
  await page.goto("/c/sandgraal-rizzen");
  await expect(page.getByTestId("state-link")).toHaveText("Settings check");
  await page.getByTestId("practice-link").click();
  await expect(page).toHaveURL(/\/c\/sandgraal-rizzen\/practice$/);
  await page.getByRole("link", { name: "Settings check" }).click();
  await expect(page).toHaveURL(/\/c\/sandgraal-rizzen\/state$/);
  await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Matches" }).click();
  // Economy is hidden for now: no tab links it.
  const tabs = page.getByRole("navigation", { name: "Matches pages" });
  await expect(tabs.getByRole("link", { name: "Last battleground" })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Economy" })).toHaveCount(0);
  await expect(page.locator('a[href^="/economy"]')).toHaveCount(0);
});
