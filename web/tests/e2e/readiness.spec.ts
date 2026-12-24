import { expect, test, type Page } from "@playwright/test";

// Bracket readiness and the lookup (M26-10) on the built app. Readiness
// renders from the character fixtures (real `char twink` output, and one
// constructed row with item sources); the lookup runs with no Blizzard client
// configured, as the test server has none, and its example page draws the
// constructed answers in fixtures/blizzard/. Wowhead's icon host is answered
// locally and nothing reaches a live service (ADR-0012).

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

async function guard(page: Page): Promise<string[]> {
  const problems: string[] = [];
  await page.route("https://wow.zamimg.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
  await page.route(/^https:\/\/(?!wow\.zamimg\.com)/, (route) => {
    problems.push(`outside request: ${route.request().url()}`);
    return route.abort();
  });
  page.on("console", (msg) => {
    if (/Content Security Policy|Content-Security-Policy/i.test(msg.text())) problems.push(msg.text());
  });
  page.on("pageerror", (err) => problems.push(err.message));
  return problems;
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test("readiness shows the percentage, each slot's gap, gate and links, from the synced report", async ({ page }) => {
  const problems = await guard(page);
  const res = await page.goto("/c/sandgraal-rizzen/readiness");
  expect(res?.status()).toBe(200);
  expect(res?.headers()["x-robots-tag"]).toContain("noindex");
  await page.waitForLoadState("networkidle");

  await expect(page.getByTestId("ready-title")).toContainText("Sandgraal Rizzen");
  await expect(page.getByTestId("synced-char-twink")).toContainText("Last sent");
  await expect(page.getByTestId("ready-percent")).toHaveText("60%");
  await expect(page.getByTestId("ready-summary")).toContainText("60% ready for level 39");
  await expect(page.getByTestId("ready-counts")).toContainText("0 of 12 scored slots");
  await expect(page.getByTestId("ready-counts")).toContainText("3 worn items are not scored");
  await expect(page.getByTestId("ready-planner")).toHaveAttribute(
    "href",
    "https://forevertwinking.com/planner?class=warlock&race=undead&bracket=l39",
  );
  await expect(page.getByTestId("ready-sources-absent")).toContainText("With the Questie addon installed");

  // Legs: an upgrade of 7.8, with both items and their Wowhead pages.
  const legs = page.getByTestId("ready-7");
  await expect(legs).toContainText("Filigreed Shadow Leggings");
  await expect(legs).toContainText("Shadoweave Pants");
  await expect(legs.locator(".gap-chip")).toHaveText("+7.8");
  await expect(legs).toContainText("Requires level 37");
  await expect(page.getByTestId("ready-wowhead-best-7")).toHaveAttribute("href", /^https:\/\/www\.wowhead\.com\/forever\/item=\d+$/);
  await expect(page.getByTestId("ready-wowhead-worn-7")).toHaveAttribute("href", /^https:\/\/www\.wowhead\.com\/forever\/item=\d+$/);
  await expect(page.getByTestId("ready-planner-7")).toHaveAttribute("href", /^https:\/\/forevertwinking\.com\/planner\?/);
  await expect(page.getByTestId("ready-wowhead-best-7")).toHaveAttribute("rel", "noopener noreferrer");

  // The upgrades come first, in "Do next" order; the method is closed.
  await expect(page.getByTestId("ready-rows").locator("li").first()).toHaveAttribute("data-testid", "ready-2");
  await expect(page.getByTestId("ready-how")).not.toHaveAttribute("open", "");
  // Waist, finger and ranged: not scored, with the report's reason said once over them. Head: a suffix green, scored.
  const unscored = page.getByTestId("ready-group").filter({ hasText: "Not scored: the public game data has no stats for this item" });
  await expect(unscored).toHaveCount(1);
  await expect(unscored.getByTestId("ready-6")).toBeVisible();
  await expect(page.getByTestId("ready-1")).not.toContainText("Not scored");
  await expect(page.getByTestId("ready-1")).toContainText("Scored from its suffix");
  await expect(page.getByTestId("ready-7")).not.toContainText("Scored from its suffix");
  // Off hand: empty, the best item has no level gate.
  await expect(page.getByTestId("ready-17")).toContainText("Empty");
  await expect(page.getByTestId("ready-17")).toContainText("No level required");

  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test("readiness names quest gates and where each best item comes from (constructed sources)", async ({ page }) => {
  const problems = await guard(page);
  await page.goto("/c/constructed-sourced/readiness");
  await expect(page.getByTestId("ready-sources-absent")).toHaveCount(0);
  await expect(page.getByTestId("ready-8")).toContainText("Quest: A Constructed Errand (level 30)");
  await expect(page.getByTestId("ready-from-8")).toContainText("A reward of the quest A Constructed Errand");
  await expect(page.getByTestId("ready-17")).toContainText("Quest: A Constructed Lesson");
  await expect(page.getByTestId("ready-from-7")).toHaveText("Drops from Constructed Cultist (1.5%, Constructed Hollow)");
  // Wrist: the worn item needs level 40, above the 39 bracket, so it counts as nothing.
  await expect(page.getByTestId("ready-9").getByTestId("above-cap")).toContainText("counts as nothing");
  await expect(page.getByTestId("ready-9").locator(".gap-chip")).toHaveText("+6.6");
  expect(problems).toEqual([]);
});

test("readiness says so when the twink report is not synced, and the character page links to it", async ({ page }) => {
  const problems = await guard(page);
  await page.goto("/c/sandgraal-rizzen-first-sync/readiness");
  await expect(page.getByTestId("not-synced-char-twink")).toContainText("Your computer has not sent");
  await expect(page.getByTestId("ready-summary")).toHaveCount(0);
  await page.goto("/c/sandgraal-rizzen");
  await expect(page.getByTestId("readiness-link")).toHaveAttribute("href", "/c/sandgraal-rizzen/readiness");
  expect(problems).toEqual([]);
});

test("the lookup says it is not configured and asks nothing", async ({ page }) => {
  const problems = await guard(page);
  const res = await page.goto("/lookup?region=us&name=Sandgraal&realm=Rizzen");
  expect(res?.status()).toBe(200);
  await expect(page).toHaveURL(/\/search\?q=Sandgraal\+Rizzen&type=character&region=us$/);
  await expect(page.getByTestId("lookup-not-configured")).toContainText("not configured");
  await expect(page.getByTestId("lookup-result")).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test("the lookup refuses a bad name before anything is asked", async ({ page }) => {
  await page.goto("/lookup?region=us&name=Sand1&realm=Rizzen");
  await expect(page.getByTestId("search-invalid")).toContainText("letters only");
});

test("the lookup route reports not configured, and refuses bad input, as JSON", async ({ request }) => {
  const ok = await request.get("/api/lookup?region=us&name=Sandgraal&realm=Rizzen");
  expect(ok.status()).toBe(503);
  expect(await ok.json()).toMatchObject({ error: "not-configured" });
  expect(ok.headers()["cache-control"]).toBe("private, no-store");
  const bad = await request.get("/api/lookup?region=us&name=Sandgraal&realm=..%2F..%2Foauth");
  expect(bad.status()).toBe(400);
  expect(await bad.json()).toMatchObject({ error: "invalid", field: "realm" });
});

test("the example answer leaves out every field Blizzard does not return and says so once", async ({ page }) => {
  const problems = await guard(page);
  await page.goto("/search/example");
  await expect(page.getByTestId("lookup-example-note")).toContainText("not a real fetch");
  await expect(page.getByTestId("lookup-name")).toContainText("Sandgraal Rizzen");
  await expect(page.getByTestId("lookup-fetched")).toContainText("From Blizzard, fetched");
  // Shown in the reader's local time; UTC on hover.
  await expect(page.getByTestId("lookup-fetched").locator("time")).toHaveAttribute("title", "14 Dec 2026, 12:00 UTC");
  await expect(page.getByTestId("lookup-headline")).toHaveText("Level 29 · Undead · Warlock");
  await expect(page.getByTestId("field-level")).toContainText("29");
  // A field Blizzard did not return has no row: said once, quietly, at the end.
  await expect(page.getByTestId("field-spec")).toHaveCount(0);
  // Forever's equipment carries no item level: none is shown or guessed.
  await expect(page.getByTestId("lookup-ilvl-HEAD")).toHaveCount(0);
  await expect(page.getByTestId("missing")).toHaveCount(0);
  await expect(page.getByTestId("lookup-missing")).toHaveText(
    "Blizzard's public profile has no specialization or per-item levels for this character.",
  );
  await expect(page.getByTestId("lookup-item-HEAD").locator("a")).toHaveAttribute(
    "href",
    "https://www.wowhead.com/forever/item=253981",
  );
  // A level 29 character is compared with the level 29 lists (build 1.60.1.71542); every other level is offered.
  await expect(page.getByTestId("lookup-readiness").getByTestId("ready-summary")).toContainText("ready for level 29");
  await expect(page.getByTestId("lookup-readiness-missing")).toHaveCount(0);
  for (const b of [19, 39, 49, 59]) {
    await expect(page.getByTestId(`lookup-bracket-${b}`)).toHaveAttribute("href", `/search/example?bracket=${b}`);
  }
  await expect(page.getByTestId("lookup-result")).toContainText("Character data from Blizzard Entertainment");
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test("the example answer is a dressed character: the percentage and Do next, then the slots (M31-05)", async ({ page }) => {
  const problems = await guard(page);
  await page.goto("/search/example?bracket=39");
  await page.getByTestId("lookup-bracket-29").click();
  await expect(page).toHaveURL(/\/search\/example\?bracket=29$/);
  const ready = page.getByTestId("lookup-readiness");
  await expect(ready.getByTestId("ready-summary")).toContainText("ready for level 29");
  expect(Number((await ready.getByTestId("ready-percent").textContent())?.replace("%", ""))).toBeGreaterThanOrEqual(80);
  await expect(ready.getByTestId("ready-counts")).toContainText("of 16 scored slots");
  await expect(ready.getByTestId("ready-counts")).not.toContainText("not scored");
  await expect(ready.getByTestId("ready-setup")).toHaveCount(0);
  await expect(ready.getByTestId("next-step").first()).toBeVisible();
  await expect(ready.getByTestId("ready-planner")).toHaveAttribute(
    "href",
    "https://forevertwinking.com/planner?class=warlock&race=undead&bracket=l29",
  );
  await expect(ready.getByTestId("ready-planner")).toContainText("outside site");
  await expect(ready.getByTestId("lookup-readiness-source")).toContainText("build 1.60.1.71542");
  await expect(ready.getByTestId("lookup-readiness-source")).toContainText("wago.tools");
  await expect(ready.getByTestId("lookup-brackets")).toContainText("level 19");
  // Feet: the worn Spidersilk Boots against Defiler's Cloth Boots, an upgrade of 1.6.
  const feet = ready.getByTestId("ready-8");
  await expect(feet).toContainText("Spidersilk Boots");
  await expect(feet).toContainText("Defiler's Cloth Boots");
  await expect(feet.locator(".gap-chip")).toHaveText("+1.6");
  await expect(feet).toContainText("Requires level 28");
  // Off hand: a two-handed staff is worn, so it is not compared.
  await expect(ready.getByTestId("ready-group").getByTestId("ready-17")).toContainText("Empty");
  await expect(ready.getByTestId("ready-sources-absent")).toContainText("Questie");
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test("what the percentage counts is on the first screen (M31-05)", async ({ page }) => {
  await guard(page);
  for (const size of [{ width: 1280, height: 720 }, { width: 375, height: 740 }]) {
    await page.setViewportSize(size);
    for (const [path, line] of [
      ["/c/sandgraal-rizzen/readiness", "Compared on 12 of 17 slots; 3 worn items could not be scored; 2 more cannot be compared."],
      ["/search/example", "Compared on 16 of 17 slots; 1 cannot be compared."],
      ["/characters/listed/us/Constructed%20Example", "Compared on 14 of 17 slots; 13 are empty; 3 worn items could not be scored."],
    ] as const) {
      await page.goto(path);
      const said = page.getByTestId("ready-compared");
      await expect(said, path).toHaveText(line);
      const box = await said.boundingBox();
      expect((box?.y ?? Infinity) + (box?.height ?? 0), `${path} at ${size.width}`).toBeLessThanOrEqual(size.height);
    }
  }
});

test("the example refuses a bracket the table does not list, and falls back to the level's", async ({ page }) => {
  await page.goto("/search/example?bracket=30");
  await expect(page.getByTestId("lookup-readiness").getByTestId("ready-summary")).toContainText("ready for level 29");
});

test("the example offers the brackets above the level's too, each from the newest build (M26-31)", async ({ page }) => {
  for (const b of [49, 59]) {
    await page.goto(`/search/example?bracket=${b}`);
    const ready = page.getByTestId("lookup-readiness");
    await expect(ready.getByTestId("ready-summary")).toContainText(`ready for level ${b}`);
    await expect(ready.getByTestId("lookup-readiness-source")).toContainText("build 1.60.1.71542");
  }
});
