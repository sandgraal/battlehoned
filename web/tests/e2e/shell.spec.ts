import { expect, test } from "@playwright/test";

// The site's shell (M27-02): the look taken from `wowlab ui` (its fonts, the
// art behind the page, text that fits in both colour schemes), the header's
// sections and their tabs, the character picker, and the placeholder pages.

const PAGES = ["/", "/me", "/privacy", "/lookup/example", "/addons", "/economy", "/backups", "/characters"];
const ID = "sandgraal-rizzen";
const PLACEHOLDERS: [string, string][] = [
  ["/characters", "char list"],
  [`/c/${ID}/opponents`, "char pvp"],
  [`/c/${ID}/model`, "char model"],
  [`/c/${ID}/talents`, "talents char"],
  [`/c/${ID}/looks`, "looks show"],
  ["/live", "live recap"],
  ["/sync", "sync log"],
  ["/commands", "--help"],
  ["/explorer", "tree"],
  ["/lookup/items", "lookup --help"],
  ["/addons/share", "share show"],
  ["/addons/merge", "sv merge"],
  ["/crew", "crew list"],
];

// No request leaves this machine (ADR-0012): the character pages name item
// icons on Wowhead's host, and later ones Blizzard's render host.
test.beforeEach(async ({ page, baseURL }) => {
  const own = new URL(baseURL ?? "").origin;
  await page.route(
    (url) => url.origin !== own,
    (route) => route.abort(),
  );
});

for (const scheme of ["dark", "light"] as const) {
  test(`${scheme}: the fonts and the art load from this site, and nothing fails`, async ({ page }) => {
    const failed: string[] = [];
    page.on("response", (res) => {
      if (res.status() >= 400) failed.push(res.url());
    });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, ""));
    });
    expect(fonts).toEqual(expect.arrayContaining(["Inter", "Sora"]));
    const art = await page
      .locator(".art-ground img, .art-hero img")
      .evaluateAll((els) => els.map((e) => (e as HTMLImageElement).naturalWidth));
    expect(art).toHaveLength(2);
    for (const width of art) expect(width).toBeGreaterThan(0);
    expect(failed).toEqual([]);
  });

  test(`${scheme}: every page's text stays inside the window`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    for (const path of PAGES) {
      await page.goto(path);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, path).toBeLessThanOrEqual(1);
    }
  });
}

test("every link in the header and its tabs resolves", async ({ page, request }) => {
  const seen = new Set<string>();
  for (const start of [`/c/${ID}`, `/c/${ID}/keybinds`, "/addons", "/backups", "/live", "/sync"]) {
    await page.goto(start);
    const hrefs = await page
      .locator('nav[aria-label="Site"] a, [data-testid="section-tabs"] a, [data-testid="account-link"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
    for (const href of hrefs) seen.add(href);
  }
  expect(seen.size).toBeGreaterThan(20);
  for (const href of seen) expect((await request.get(href)).status(), href).toBe(200);
});

test("the header marks the section and the tab the page is in", async ({ page }) => {
  const nav = page.getByRole("navigation", { name: "Site" });
  await page.goto("/addons");
  await expect(nav.locator('[aria-current="page"]')).toHaveText("Addons");
  await nav.getByRole("link", { name: "Advanced" }).click();
  await expect(nav.locator('[aria-current="page"]')).toHaveText("Advanced");
  const tabs = page.getByTestId("section-tabs");
  await tabs.getByRole("link", { name: "Privacy" }).click();
  await expect(tabs.locator('[aria-current="page"]')).toHaveText("Privacy");
});

test("the header is as tall as --header-h says, also on the narrowest phone", async ({ page }) => {
  for (const width of [360, 412, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/c/${ID}`);
    const [drawn, said] = await page.evaluate(() => [
      document.querySelector(".site-header")?.getBoundingClientRect().height ?? 0,
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-h")),
    ]);
    expect(Math.abs(drawn - said), `${width}px: ${drawn} drawn, ${said} said`).toBeLessThanOrEqual(8);
  }
});

test("the character picker keeps the page", async ({ page }) => {
  await page.goto(`/c/${ID}/practice`);
  await page.getByTestId("character-switcher").selectOption(`${ID}-13`);
  await expect(page).toHaveURL(new RegExp(`/c/${ID}-13/practice$`));
});

for (const [path, command] of PLACEHOLDERS) {
  test(`${path} names its local command`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.getByTestId("placeholder").getByTestId("local-command-text")).toContainText(`wowlab ${command}`);
  });
}

test("a placeholder for a character that does not exist is a 404", async ({ page }) => {
  expect((await page.goto("/c/nobody/talents"))?.status()).toBe(404);
});
