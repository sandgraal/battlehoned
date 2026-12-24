import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// The menu leads with gear, keys and macros, and backups (M30-13), on the demo
// (the stand-in for a player with characters): every old address opens, the
// other tools sit under "More", and More works by mouse, touch and keyboard.
// The menu and the keys and matches pages of a visitor with no character are
// not drawn here, since the test build has no database;
// tests/unit/shellmenu.test.tsx renders them. Run at
// phone and desktop widths by the two projects.

const ID = "sandgraal-rizzen";
const nav = (page: import("@playwright/test").Page) => page.getByRole("navigation", { name: "Site" });

test.beforeEach(async ({ page, baseURL }) => {
  const own = new URL(baseURL ?? "").origin;
  await page.route(
    (url) => url.origin !== own,
    (route) => route.abort(),
  );
});

// No entry hidden or cut, whatever the width, and no sideways scroll.
test("all five entries are fully in view from 320 px up", async ({ page }) => {
  for (const width of [320, 360, 412, 768, 1093, 1280, 1536]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/characters");
    const entries = nav(page).locator("> a, > div > button");
    await expect(entries).toHaveCount(5);
    for (const entry of await entries.all()) await expect(entry, `${width}px`).toBeInViewport({ ratio: 1 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${width}px`).toBeLessThanOrEqual(1);
    const [drawn, said, position] = await page.evaluate(() => [
      document.querySelector(".site-header")?.getBoundingClientRect().height ?? 0,
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-h")),
      getComputedStyle(document.querySelector(".site-header") as Element).position,
    ]);
    if (width < 760) {
      // On a phone the header scrolls away with the page, and says it covers nothing.
      expect(position, `${width}px`).toBe("static");
      expect(said, `${width}px`).toBe(0);
    } else {
      expect(position, `${width}px`).toBe("sticky");
      expect(Math.abs(drawn - said), `${width}px: header ${drawn} drawn, ${said} said`).toBeLessThanOrEqual(8);
    }
  }
});

// A jump to #something lands below the sticky header. /me#setup needs a
// database, so the nearest the test build draws: a panel of /sync, which has
// no scroll margin of its own.
test("a jump to a section lands its heading below the header", async ({ page }) => {
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/sync#log");
    await expect(page.locator("#log")).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    const [top, headerBottom] = await page.evaluate(() => [
      document.querySelector("#log")?.getBoundingClientRect().top ?? 0,
      document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0,
    ]);
    expect(top, `${width}px`).toBeGreaterThanOrEqual(Math.max(0, headerBottom));
  }
});

test("on a short phone the open More list scrolls, and its last link can be reached and clicked", async ({ page }) => {
  for (const [width, height] of [[320, 640], [360, 640]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/characters");
    await page.getByTestId("more-button").click();
    const list = page.getByTestId("more-list");
    await expect(list).toBeVisible();
    const box = await list.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0), `${width}x${height}`).toBeLessThanOrEqual(height);
    const last = list.locator("a").last();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    await last.click();
    await expect(page).toHaveURL(/\/privacy$/);
  }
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
  for (const other of ["Crew", "Looks", "Practice", "Live", "Economy", "Addons", "Advanced"]) {
    await expect(nav(page).getByRole("link", { name: other })).toHaveCount(0);
  }
  await expect(nav(page).getByRole("link", { name: "Keybinds & macros" })).toHaveAttribute("href", `/c/${ID}/keybinds`);
});

test("More opens by click or tap, lists every other tool and every link opens", async ({ page, request }) => {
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
  `/c/${ID}/timeline`, "/keybinds", "/matches",
];

test("every old address still opens", async ({ page }) => {
  for (const path of OLD) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBeLessThan(400);
    await expect(page.locator("h1").first(), path).toBeVisible();
  }
});

test("Keybinds & macros and Matches send a visitor with a character to its pages", async ({ page }) => {
  await page.goto("/keybinds");
  await expect(page).toHaveURL(new RegExp(`/c/${ID}/keybinds$`));
  await page.goto("/matches");
  await expect(page).toHaveURL(new RegExp(`/c/${ID}/matches$`));
});

test("signed out, the home page leads with the three and says what needs the app", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("See how your character is doing");
  const leads = page.getByTestId("home-leads").locator("li");
  await expect(leads).toHaveCount(3);
  await expect(leads.nth(0)).toContainText("gear compares");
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
  // My characters, the character page and Backups show their own data first (M31-02, M31-04).
  for (const path of [`/c/${ID}/readiness`, `/c/${ID}/keybinds`]) {
    await page.goto(path);
    const says = page.getByTestId("page-says");
    await expect(says, path).toHaveCount(1);
    const text = (await says.textContent()) ?? "";
    expect(text.length, path).toBeGreaterThan(40);
    expect(text, path).not.toMatch(/snapshot|sync packet|\bguard\b|\bscope\b|\blab\b/i);
    expect(text, path).toMatch(/needs?\b|sign-in|Sign in/);
  }
});

test("the character pages show their data first, with how it works closed", async ({ page }) => {
  for (const [path, first] of [["/characters", "roster-card"], [`/c/${ID}`, "panel-char-gear"], ["/backups", "snapshot"]] as const) {
    await page.goto(path);
    await expect(page.getByTestId(first).first(), path).toBeVisible();
    await expect(page.getByTestId("page-says"), path).toHaveCount(0);
    const how = page.locator("main details.explain");
    await expect(how, path).toHaveCount(1);
    await expect(how, path).not.toHaveAttribute("open", "");
  }
  // A computer has sent the demo's characters, so no setup prompt.
  await page.goto("/characters");
  await expect(page.getByTestId("setup-note")).toHaveCount(0);
});

test.describe("with a kept shell choice", () => {
  test.use({ storageState: POSIX_KEPT });
  test("the menu fits the header at this width", async ({ page }) => {
    await page.goto(`/c/${ID}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
