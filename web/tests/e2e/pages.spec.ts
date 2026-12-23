import { expect, test, type Page } from "@playwright/test";

import raw from "../../fixtures/matches.json";

// Smoke tests on the built app, rendering from the constructed fixtures.

interface FixtureMatch {
  match_id: string;
  status: string;
  player: { name: string };
  opponents: { name: string }[];
  killed_by: { killer_name: string }[];
}

const matches = raw as FixtureMatch[];
const opponentNames = [
  ...new Set(matches.flatMap((m) => [...m.opponents.map((o) => o.name), ...m.killed_by.map((d) => d.killer_name)])),
];
const finalMatch = matches.find((m) => m.status === "final");
const provisionalMatch = matches.find((m) => m.status === "provisional");
if (!finalMatch || !provisionalMatch) throw new Error("fixtures need a final and a provisional match");

const PAGES = ["/", `/r/${finalMatch.match_id}`, "/me", "/privacy", "/search"];

async function expectCommonChrome(page: Page) {
  // Quiet launch: noindex on every page.
  const robots = page.locator('meta[name="robots"]');
  await expect(robots).toHaveAttribute("content", /noindex/);
  await expect(robots).toHaveAttribute("content", /nofollow/);
  // The Blizzard attribution footer.
  await expect(page.getByTestId("site-footer")).toContainText("Game data from Blizzard Entertainment");
  // Demo mode says so.
  await expect(page.getByTestId("demo-banner")).toContainText("Demo data");
}

async function expectNoForeignScript(page: Page, origin: string) {
  const srcs = await page.locator("script[src]").evaluateAll((els) =>
    els.map((e) => (e as HTMLScriptElement).src),
  );
  for (const src of srcs) expect(new URL(src).origin).toBe(origin);
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

for (const path of PAGES) {
  test(`${path} renders under the CSP with noindex, the footer, the demo banner, and no outside script`, async ({
    page,
    baseURL,
  }) => {
    const violations: string[] = [];
    page.on("console", (msg) => {
      if (/Content Security Policy|Content-Security-Policy/i.test(msg.text())) violations.push(msg.text());
    });
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("requestfailed", (req) => errors.push(`failed: ${req.url()}`));
    let scripts = 0;
    page.on("requestfinished", (req) => {
      if (req.resourceType() === "script") scripts += 1;
    });
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    const headers = res?.headers() ?? {};
    expect(headers["x-robots-tag"]).toContain("noindex");
    expect(headers["content-security-policy"]).toContain("default-src 'self'");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["strict-transport-security"]).toBe("max-age=63072000; includeSubDomains");
    // The page hydrates under the policy: no violation, no script error.
    await page.waitForLoadState("networkidle");
    expect(violations).toEqual([]);
    expect(errors).toEqual([]);
    expect(scripts).toBeGreaterThan(0);
    await expectCommonChrome(page);
    await expectNoForeignScript(page, new URL(baseURL ?? "").origin);
    await expectNoHorizontalScroll(page);
  });
}

test("the landing page says what it does and how to connect", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("what makes it stronger next");
  await expect(page.getByRole("heading", { name: "How to connect it" })).toBeVisible();
  await page.getByRole("link", { name: "See a sample match recap" }).click();
  await expect(page.getByTestId("public-recap")).toBeVisible();
});

test("the landing page's pictures load and are described, with no sideways scroll", async ({ page }, info) => {
  await page.goto("/");
  const pictures = page.locator(".landing img");
  await expect(pictures).toHaveCount(3);
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect(picture).toHaveAttribute("alt", /\S{3}/);
    await expect.poll(() => picture.evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  const shots = process.env.WEB_SHOTS_DIR;
  if (shots) await page.screenshot({ path: `${shots}/m28-01-home-${info.project.name}.png`, fullPage: true });
});

test("a final recap shows the final badge and the player's figures", async ({ page }) => {
  await page.goto(`/r/${finalMatch.match_id}`);
  await expect(page.getByTestId("status-badge")).toHaveAttribute("data-status", "final");
  await expect(page.getByTestId("status-badge")).toHaveText("Final");
  await expect(page.getByTestId("public-recap")).toContainText(finalMatch.player.name);
  await expect(page.getByTestId("stat-damage")).not.toBeEmpty();
});

test("a provisional recap shows the provisional badge", async ({ page }) => {
  await page.goto(`/r/${provisionalMatch.match_id}`);
  await expect(page.getByTestId("status-badge")).toHaveAttribute("data-status", "provisional");
  await expect(page.getByTestId("status-badge")).toHaveText("Provisional");
});

for (const m of matches) {
  test(`public recap ${m.match_id} holds no opponent name`, async ({ page }) => {
    await page.goto(`/r/${m.match_id}`);
    await expect(page.getByTestId("public-recap")).toBeVisible();
    const html = await page.content();
    for (const name of opponentNames) expect(html).not.toContain(name);
  });
}

test("an unknown recap is a 404", async ({ page }) => {
  const res = await page.goto("/r/no-such-match");
  expect(res?.status()).toBe(404);
  await expect(page.getByTestId("not-found")).toBeVisible();
});

test("/me shows win rate by battleground and bracket, and the opponent record", async ({ page }) => {
  await page.goto("/me");
  await expect(page.getByTestId("overall-rate")).toHaveText(/\d+%/);
  await expect(page.getByTestId("by-map")).toContainText("Warsong Gulch");
  await expect(page.getByTestId("by-map")).toContainText("Arathi Basin");
  await expect(page.getByTestId("by-bracket")).toContainText("20-29");
  await expect(page.getByTestId("by-bracket")).toContainText("10-19");
  // Private to the player: their own page names opponents.
  const first = opponentNames[0] ?? "";
  await expect(page.getByTestId("opponents")).toContainText(first);
  await expect(page.getByTestId("match-list").locator("li")).toHaveCount(matches.length);
});

test("/privacy covers deletion and opponent names", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.getByTestId("privacy")).toContainText("within one day");
  await expect(page.getByTestId("privacy")).toContainText("never names another player");
});

test("robots.txt disallows everything", async ({ request }) => {
  const res = await request.get("/robots.txt");
  expect(res.status()).toBe(200);
  const body = await res.text();
  expect(body).toMatch(/User-Agent: \*/i);
  expect(body).toMatch(/Disallow: \/\s*$/m);
});

test("a recap's share link uses the serving host, not a hard-coded one", async ({ page, baseURL }) => {
  await page.goto(`/r/${finalMatch.match_id}`);
  await expect(page.getByTestId("share-url")).toHaveValue(`${baseURL ?? ""}/r/${finalMatch.match_id}`);
  const og = page.locator('meta[property="og:url"]');
  await expect(og).toHaveAttribute("content", `${baseURL ?? ""}/r/${finalMatch.match_id}`);
});

test("the new art is there, chosen by class, battleground and result", async ({ page }) => {
  await page.goto("/me");
  await expect(page.getByTestId("match-list").getByTestId("match-scene").first().locator("img").first()).toHaveAttribute(
    "src",
    /\/art\/field-(flag|resources)-small\.webp/,
  );
  await page.getByTestId("match-list").getByRole("link").first().click();
  const scene = page.getByTestId("public-recap").getByTestId("match-scene");
  await expect(scene.locator(".match-scene-field")).toHaveAttribute("src", /\/art\/field-(flag|resources)\.webp/);
  await expect(scene.locator(".match-scene-field")).toHaveJSProperty("complete", true);
  await page.goto("/characters");
  await expect(page.getByRole("img", { name: /throne room/ })).toBeVisible();
});
