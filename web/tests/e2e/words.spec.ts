import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import raw from "../../fixtures/matches.json";

// M30-15: what a page shows says neither "twink" nor the project's first name,
// and none calls the app Sandgraal. Title, description, link-preview tags and
// the words on the page, for every public page and the ones a signed-in
// player sees in the demo. (tests/unit/page-words.test.ts reads the source for
// the sentences no page renders here.)

const final = (raw as { match_id: string; status: string }[]).find((m) => m.status === "final");
if (!final) throw new Error("fixtures need a final match");
const C = "/c/sandgraal-rizzen";

const PAGES = [
  "/",
  "/me",
  "/privacy",
  "/search",
  "/search/example",
  "/commands",
  "/addons",
  "/addons/merge",
  "/addons/share",
  "/backups",
  "/characters",
  "/sync",
  "/crew",
  "/economy",
  "/explorer",
  "/keybinds",
  "/live",
  "/matches",
  "/t",
  `/r/${final.match_id}`,
  "/no-such-page",
  C,
  `${C}/readiness`,
  `${C}/simc`,
  `${C}/talents`,
  `${C}/practice`,
  `${C}/timeline`,
  `${C}/looks`,
  `${C}/keybinds`,
  `${C}/matches`,
  `${C}/opponents`,
  `${C}/state`,
];

/**
 * What may stay, each with its reason: somebody else's site, by its own name;
 * and two macros the demo's real capture holds under these names
 * (macros-cache.txt of the lab fixtures). A macro's name is the player's own
 * text, shown as they wrote it, and the Keybinds page lists every macro when
 * none needs a look.
 */
const ALLOWED = [/forevertwinking/gi, /\baa wowlab two\b/g, /\bzz wowlab one\b/g];
/** The first name, the word, and the working name before this one. Sandgraal is a character in the demo, so it is not here: the app's name is `Battlehoned`, pinned below. */
const OLD = /twink|wow[-_ ]?lab|BG Companion/i;
/** The app called Sandgraal, in any of the ways a sentence would. */
const APP_SANDGRAAL = /\b(?:welcome to|about|install|use|open|run) sandgraal\b|\bsandgraal (?:app|companion|site|lab)\b|sandgraal\.com/i;

const SHOTS = process.env.WORDS_SHOTS;

for (const path of PAGES) {
  test(`${path} says nothing of the old names`, async ({ page }, info) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const seen: string[] = [await page.title()];
    for (const sel of [
      'meta[name="description"]',
      'meta[name="application-name"]',
      'meta[property="og:title"]',
      'meta[property="og:site_name"]',
      'meta[property="og:description"]',
      'meta[property="og:image:alt"]',
      'meta[name="twitter:title"]',
      'meta[name="twitter:description"]',
    ]) {
      seen.push(...(await page.locator(sel).evaluateAll((els) => els.map((e) => e.getAttribute("content") ?? ""))));
    }
    seen.push(...(await page.locator("a, img, button, input").evaluateAll((els) =>
      els.flatMap((e) => [e.getAttribute("alt"), e.getAttribute("title"), e.getAttribute("aria-label"), e.getAttribute("placeholder")].filter(Boolean) as string[]),
    )));
    seen.push(await page.locator("body").innerText());
    for (const text of seen) {
      let rest = text;
      for (const a of ALLOWED) rest = rest.replace(a, "");
      expect(rest, `${path}: ${text.slice(0, 80)}`).not.toMatch(OLD);
      expect(rest).not.toMatch(APP_SANDGRAAL);
    }
    if (path === "/") {
      await expect(page).toHaveTitle("Battlehoned");
      await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute("content", "Battlehoned");
      await expect(page.locator("a.brand")).toHaveText("Battlehoned");
      // What the gear comparison covers, said where it is promised.
      await expect(page.locator(".hero-band .lead")).toContainText("(19, 29, 39, 49 or 59) where the site has a list");
      await expect(page.getByTestId("home-leads").locator("li").nth(0)).toContainText("A level 24 character is compared with the level 29 list; level 60 with 59.");
    }
    if (path === "/privacy") await expect(page).toHaveTitle("Privacy · Battlehoned");
    if (SHOTS && ["/", "/privacy", "/me", "/sync", C, `${C}/readiness`, "/commands"].includes(path)) {
      mkdirSync(SHOTS, { recursive: true });
      const name = (path === "/" ? "home" : path.replace(/^\//, "").replaceAll("/", "-")) + `-${info.project.name}.png`;
      await page.screenshot({ path: join(SHOTS, name), fullPage: true });
    }
  });
}

test("the share card of a recap names the site as Battlehoned", async ({ page, request }) => {
  await page.goto(`/r/${final.match_id}`);
  await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute("content", "Battlehoned");
  const card = await request.get(`/r/${final.match_id}/opengraph-image`);
  expect(card.status()).toBe(200);
  expect(card.headers()["content-type"]).toContain("image/png");
});
