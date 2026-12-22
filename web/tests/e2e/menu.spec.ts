import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// The menu leads with gear, keys and macros, and backups (M30-13), on the demo
// (the stand-in for a signed-in player with characters) and, signed out, on
// the same build: every old address opens, the frozen areas sit under "More",
// and More works by mouse, touch and keyboard. Run at phone and desktop widths
// by the two projects.

const ID = "sandgraal-rizzen";
const nav = (page: import("@playwright/test").Page) => page.getByRole("navigation", { name: "Site" });

test.beforeEach(async ({ page, baseURL }) => {
  const own = new URL(baseURL ?? "").origin;
  await page.route(
    (url) => url.origin !== own,
    (route) => route.abort(),
  );
});

test("the menu reads: characters and gear, keybinds and macros, backups, matches, More", async ({ page }) => {
  await page.goto("/characters");
  const items = nav(page).locator("> a, > div > button");
  await expect(items).toHaveText([
    /Characters & gear/,
    /Keybinds & macros/,
    /Backups/,
    /Matches/,
    /More/,
  ]);
  for (const frozen of ["Crew", "Looks", "Practice", "Live", "Economy", "Addons", "Advanced"]) {
    await expect(nav(page).getByRole("link", { name: frozen })).toHaveCount(0);
  }
  await expect(nav(page).getByRole("link", { name: "Keybinds & macros" })).toHaveAttribute("href", `/c/${ID}/keybinds`);
});

test("More opens by click or tap, lists every frozen area and every link opens", async ({ page, request }) => {
  await page.goto("/characters");
  const more = page.getByTestId("more-button");
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  const list = page.getByTestId("more-list");
  await expect(list).toBeVisible();
  for (const word of ["Crew", "Live", "Looks", "Practice", "Installed", "Sync and setup", "Commands", "Explorer", "Privacy"]) {
    await expect(list.getByRole("link", { name: word, exact: true })).toBeVisible();
  }
  // Inside the window, whatever its width.
  const box = await list.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true);
  const hrefs = await list.locator("a").evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
  expect(hrefs.length).toBeGreaterThan(8);
  for (const href of hrefs) expect((await request.get(href)).status(), href).toBe(200);
  await more.click();
  await expect(list).toHaveCount(0);
});

test("More works by keyboard: Enter opens, arrows move, Escape closes and gives the focus back", async ({ page }) => {
  await page.goto("/characters");
  const more = page.getByTestId("more-button");
  await more.focus();
  await page.keyboard.press("Enter");
  const list = page.getByTestId("more-list");
  await expect(list).toBeVisible();
  const links = list.locator("a");
  await expect(links.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(links.nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(links.last()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(links.first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(more).toBeFocused();
  await page.keyboard.press("Space");
  await expect(list).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(page).not.toHaveURL(/\/characters$/);
});

test("a click outside closes More, and a page under More marks it and shows its own group", async ({ page }) => {
  await page.goto("/characters");
  await page.getByTestId("more-button").click();
  await expect(page.getByTestId("more-list")).toBeVisible();
  await page.locator("main").click({ position: { x: 5, y: 300 } });
  await expect(page.getByTestId("more-list")).toHaveCount(0);
  await page.goto("/privacy");
  await expect(page.getByTestId("more-button")).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("section-tabs").getByRole("link", { name: "Sync and setup" })).toBeVisible();
  await page.goto(`/c/${ID}/practice`);
  await expect(page.getByTestId("more-button")).toHaveAttribute("aria-current", "page");
});

test("the pages in the menu mark their section", async ({ page }) => {
  const marked: [string, RegExp][] = [
    ["/characters", /Characters & gear/],
    [`/c/${ID}`, /Characters & gear/],
    [`/c/${ID}/readiness`, /Characters & gear/],
    [`/c/${ID}/keybinds`, /Keybinds & macros/],
    ["/backups", /Backups/],
    [`/c/${ID}/state`, /Backups/],
    [`/c/${ID}/matches`, /Matches/],
    [`/c/${ID}/opponents`, /Matches/],
  ];
  for (const [path, label] of marked) {
    await page.goto(path);
    await expect(nav(page).locator('[aria-current="page"]'), path).toHaveText(label);
  }
});

// Every address the site had before this menu, still opening (none removed).
const OLD = [
  "/", "/me", "/characters", "/addons", "/addons/share", "/addons/merge", "/backups", "/commands", "/crew", "/crew/prices",
  "/crew/spy", "/economy", "/explorer", "/live", "/lookup", "/privacy", "/search", "/search/example", "/sync", "/t",
  `/c/${ID}`, `/c/${ID}/keybinds`, `/c/${ID}/keybinds/sheet`, `/c/${ID}/looks`, `/c/${ID}/matches`, `/c/${ID}/matches/last`,
  `/c/${ID}/opponents`, `/c/${ID}/practice`, `/c/${ID}/readiness`, `/c/${ID}/simc`, `/c/${ID}/state`, `/c/${ID}/talents`,
  `/c/${ID}/timeline`,
];

test("every old address still opens", async ({ page }) => {
  for (const path of OLD) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBeLessThan(400);
    await expect(page.locator("h1").first(), path).toBeVisible();
  }
});

test("signed out, the home page leads with the three and says what needs the app", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("gear compares");
  const leads = page.getByTestId("home-leads").locator("li");
  await expect(leads).toHaveCount(3);
  await expect(leads.nth(0)).toContainText("Gear");
  await expect(leads.nth(1)).toContainText("Keys and macros");
  await expect(leads.nth(2)).toContainText("Backups");
  await expect(page.getByTestId("home-needs")).toHaveCount(3);
  await expect(page.getByTestId("home-signin")).toBeVisible();
  const asked = page.getByTestId("home-signin-gives");
  await expect(asked).toContainText("Signing in alone");
  await expect(asked).toContainText("need the app on your computer");
  await expect(page.locator("main")).not.toContainText(/snapshot|sync packet|\bguard\b|\bscope\b|\blab\b/i);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("each main page opens with one sentence of what it gives and needs, in plain words", async ({ page }) => {
  for (const path of ["/characters", `/c/${ID}`, `/c/${ID}/readiness`, `/c/${ID}/keybinds`, "/backups", `/c/${ID}/matches`]) {
    await page.goto(path);
    const says = page.getByTestId("page-says");
    await expect(says, path).toHaveCount(1);
    const text = (await says.textContent()) ?? "";
    expect(text.length, path).toBeGreaterThan(40);
    expect(text, path).not.toMatch(/snapshot|sync packet|\bguard\b|\bscope\b|\blab\b/i);
    expect(text, path).toMatch(/needs?\b|sign-in|Sign in/);
  }
});

test.describe("with a kept shell choice", () => {
  test.use({ storageState: POSIX_KEPT });
  test("the menu fits the header at this width", async ({ page }) => {
    await page.goto(`/c/${ID}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
