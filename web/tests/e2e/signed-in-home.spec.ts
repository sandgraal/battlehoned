import { expect, test } from "@playwright/test";

import { placed, signIn, startStandIn, type StandIn } from "./standin";

// M31-16 on the built app with a signed-in player (the stand-in for Supabase;
// every row is constructed): `/` is drawn for them by the server, the menu
// opens the character played last, and My account folds the setup steps.

const PLAYER = "99999999-9999-4999-8999-999999999999";
const LAPTOP = "00000000-0000-4000-8000-00000000000a";
const OLD = "00000001-0000-4000-8000-000000000000";
const LAST = "00000002-0000-4000-8000-000000000000";
const who = (id: string, name: string, level: number, snapshot_at: string) => ({
  id,
  player_id: PLAYER,
  name,
  realm: "Testrealm",
  region: "us",
  class_name: "WARLOCK",
  level,
  snapshot_at,
});
const characters = [who(OLD, "Aaron", 2, "2026-12-01T10:00:00Z"), who(LAST, "Zed", 38, "2026-12-23T10:00:00Z")];

let site: StandIn;
let connected = true;

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  site = await startStandIn((table) =>
    table === "characters"
      ? characters
      : table === "devices" && connected
        ? [{ id: LAPTOP, revoked_at: null }]
        : table === "sync_log" && connected
          ? [{ device_id: LAPTOP }]
          : [],
  );
});
test.afterAll(async () => {
  await site.close();
});
test.beforeEach(async ({ page, context }) => {
  connected = true;
  await signIn(page, context, site.origin);
});

test("the server draws `/` for the player, and no cache may keep it", async ({ page }) => {
  // The HTML as sent, before any script: no signed-out version to flash.
  const signedIn = await page.request.get(`${site.origin}/`);
  expect(signedIn.headers()["cache-control"]).toContain("private");
  expect(signedIn.headers()["cache-control"]).toContain("no-store");
  const body = await signedIn.text();
  expect(body).not.toContain("Sign in with Battle.net");
  expect(body).toContain('data-testid="home-characters"');

  await page.goto(`${site.origin}/`);
  await expect(page).toHaveURL(`${site.origin}/`);
  await placed(page);
  await expect(page.getByTestId("home-characters")).toHaveAttribute("href", "/characters");
  await expect(page.locator('main a[href="/me#setup"]')).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  // Back to it from another page, without a full load.
  await page.getByTestId("home-characters").click();
  await expect(page).toHaveURL(/\/characters$/);
  await page.locator("header .brand").click();
  await placed(page);
  await expect(page.getByTestId("home-characters")).toBeVisible();
});

test("without a session cookie `/` is the static page", async ({ playwright }) => {
  const visitor = await playwright.request.newContext();
  const signedOut = await visitor.get(`${site.origin}/`);
  expect(signedOut.headers()["cache-control"]).not.toContain("private");
  expect(signedOut.headers()["x-nextjs-cache"]).toBe("HIT");
  expect(await signedOut.text()).toContain('data-testid="home-signin"');
  await visitor.dispose();
});

test("`/` opens on the player's own things, and switches character", async ({ page }) => {
  await page.goto(`${site.origin}/`);
  await placed(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Zed");
  for (const part of ["home-next", "home-match", "home-backup", "home-keys", "home-others"]) {
    await expect(page.getByTestId(part)).toBeVisible();
  }
  await expect(page.locator("main")).not.toContainText("For your whole adventure");
  await page.getByText("Switch character").click();
  await page.getByTestId("home-switch").getByRole("link", { name: /Aaron/ }).click();
  await expect(page).toHaveURL(`${site.origin}/?c=${OLD}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Aaron");
  const switched = await page.request.get(`${site.origin}/?c=${OLD}`);
  expect(switched.headers()["cache-control"]).toContain("no-store");
});

test("another character's `/` is its own page, from the brand link, from another page and back", async ({ page }) => {
  const heading = page.getByRole("heading", { level: 1 });
  const ahead: string[] = [];
  page.on("request", (r) => {
    if (r.headers()["next-router-prefetch"] !== undefined && new URL(r.url()).pathname === "/") ahead.push(r.url());
  });
  await page.goto(`${site.origin}/characters`);
  await page.locator("header .brand").click();
  await expect(page).toHaveURL(`${site.origin}/`);
  await expect(heading).toHaveText("Zed");
  await page.getByText("Switch character").click();
  await page.getByTestId("home-switch").getByRole("link", { name: /Aaron/ }).click();
  await expect(page).toHaveURL(`${site.origin}/?c=${OLD}`);
  await expect(heading).toHaveText("Aaron");
  await placed(page);
  await page.getByTestId("home-characters").click();
  await expect(page).toHaveURL(/\/characters$/);
  await page.goBack();
  await expect(page).toHaveURL(`${site.origin}/?c=${OLD}`);
  await expect(heading).toHaveText("Aaron");
  await page.locator("header .brand").click();
  await expect(page).toHaveURL(`${site.origin}/`);
  await expect(heading).toHaveText("Zed");
  expect(ahead).toEqual([]);
});

test("the menu opens the character played last", async ({ page }) => {
  await page.goto(`${site.origin}/characters`);
  const nav = page.getByRole("navigation", { name: "Site" });
  await expect(nav.getByRole("link", { name: "Keybinds & macros" })).toHaveAttribute("href", `/c/${LAST}/keybinds`);
  await expect(page.getByTestId("character-switcher")).toHaveValue(LAST);
  await page.goto(`${site.origin}/keybinds`);
  await expect(page).toHaveURL(`${site.origin}/c/${LAST}/keybinds`);
  await page.goto(`${site.origin}/matches`);
  await expect(page).toHaveURL(`${site.origin}/c/${LAST}/matches`);
});

test("My account folds the setup steps, and #setup opens them", async ({ page }) => {
  await page.goto(`${site.origin}/me`);
  const fold = page.getByTestId("setup-fold");
  await expect(fold).not.toHaveAttribute("open", "");
  await fold.getByText("Set up another computer").click();
  await expect(fold).toHaveAttribute("open", "");
  await page.goto(`${site.origin}/me#setup`);
  await expect(page.getByTestId("setup-fold")).toHaveAttribute("open", "");

  connected = false;
  await page.goto(`${site.origin}/me`);
  await expect(page.getByTestId("setup-fold")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Set up your computer" })).toBeVisible();
});
