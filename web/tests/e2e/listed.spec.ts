import { expect, test } from "@playwright/test";

// Listed characters (M30-01), on the demo: five constructed listings answered
// by the demo's stand-in for Blizzard (src/lib/demoblizzard.ts), through the
// real lookup. No test reaches Blizzard. Run at phone and desktop widths by
// the two projects.

test.beforeEach(async ({ page }) => {
  await page.route("https://render.worldofwarcraft.com/**", (route) => route.fulfill({ status: 404, body: "" }));
});

test("the home page has one main action and says what sign-in gives", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("home-signin")).toHaveText("Sign in with Battle.net");
  await expect(page.getByTestId("home-signin")).toHaveAttribute("href", "/api/auth/bnet/start");
  await expect(page.getByTestId("home-signin-gives")).toContainText("Anyone can sign in");
  await expect(page.locator("body")).not.toContainText(/invited|invite/i);
  await expect(page.locator("body")).toContainText("The website never writes to your computer");
  await expect(page.locator("ol.step-cards li")).toHaveCount(3);
  await expect(page.locator("ol.step-cards")).not.toContainText("combat logging");
  await page.screenshot({ path: `test-results/m30-01-home-${test.info().project.name}.png`, fullPage: true });
});

test("five listed characters, none synced: each a card with its own answer", async ({ page }) => {
  await page.goto("/characters");
  const listed = page.getByTestId("roster-listed");
  await expect(listed).toHaveCount(5);
  const example = listed.filter({ hasText: "Constructed Example" });
  await expect(example.getByTestId("listed-level")).toHaveText("30");
  await expect(example.getByTestId("listed-class")).toHaveText("Warlock");
  await expect(example.getByTestId("listed-fetched")).toContainText("From Blizzard, fetched");
  await expect(listed.filter({ hasText: "Frostbolt Demo" }).getByTestId("listed-class")).toHaveText("Mage");
  // Below level 10: no public profile, said plainly; Blizzard busy: said plainly. The rest of the page stands.
  await expect(listed.filter({ hasText: "Tiny Newcomer" }).getByTestId("listed-note")).toContainText("below level 10");
  await expect(listed.filter({ hasText: "Busy Example" }).getByTestId("listed-note")).toContainText("busy");
  // The class icon and portrait show once known; no link or gear promise where the page has nothing to add.
  await expect(example.getByTestId("listed-class-icon")).toHaveAttribute("src", /classicon_warlock/);
  await expect(listed.filter({ hasText: "Frostbolt Demo" }).getByTestId("listed-portrait")).toHaveAttribute("src", /frostbolt-demo/);
  const tiny = listed.filter({ hasText: "Tiny Newcomer" });
  await expect(tiny.getByRole("link")).toHaveCount(0);
  const busy = listed.filter({ hasText: "Busy Example" });
  await expect(busy).not.toContainText("gear");
  await expect(busy.getByRole("link")).toHaveCount(1);
  await expect(example.getByRole("link", { name: "See gear and readiness" })).toBeVisible();
  await expect(page.getByTestId("roster-card")).toHaveCount(2);
  // Two characters here came from a computer, so no setup prompt.
  await expect(page.getByTestId("setup-note")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(/claimed/i);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: `test-results/m30-01-characters-${test.info().project.name}.png`, fullPage: true });
});

test("a listed character opens its gear and readiness", async ({ page }) => {
  await page.goto("/characters");
  await page.getByTestId("roster-listed").filter({ hasText: "Constructed Example" }).getByRole("link", { name: "Constructed Example" }).click();
  await expect(page).toHaveURL(/\/characters\/listed\/us\/Constructed%20Example$/);
  await expect(page.getByTestId("lookup-result")).toBeVisible();
  // The equipped list is closed below the readiness block.
  await page.getByTestId("lookup-equipped").locator("summary").click();
  await expect(page.getByTestId("lookup-items")).toBeVisible();
  // What needs the app is said once, with one button.
  await expect(page.getByTestId("setup-button")).toHaveCount(1);
  await expect(page.getByTestId("ready-setup")).toContainText("cannot be scored from Blizzard");
  await expect(page.getByTestId("lookup-readiness")).toBeVisible();
  await expect(page.getByTestId("lookup-fetched")).toContainText("From Blizzard, fetched");
  await expect(page.getByRole("heading", { name: /Constructed Example/ })).toHaveCount(1);
  await expect(page.getByTestId("missing")).toHaveCount(0);
  await expect(page.getByTestId("lookup-missing")).toContainText("the companion adds them");
  await expect(page.getByTestId("setup-button")).toHaveAttribute("href", "/me#setup");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: `test-results/m30-01-listed-character-${test.info().project.name}.png`, fullPage: true });
});

test("a listed character below level 10 and one Blizzard is busy on keep their page", async ({ page }) => {
  await page.goto("/characters/listed/us/Tiny%20Newcomer");
  await expect(page.getByTestId("lookup-not-found")).toContainText("below level 10");
  await page.goto("/characters/listed/us/Busy%20Example");
  await expect(page.getByTestId("lookup-busy")).toBeVisible();
});

test("a name the player was not listed is not looked up", async ({ page }) => {
  const res = await page.goto("/characters/listed/us/Someone%20Else");
  expect(res?.status()).toBe(404);
});
