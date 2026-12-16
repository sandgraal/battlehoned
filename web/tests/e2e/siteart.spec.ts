import { expect, test } from "@playwright/test";

// The site's own pictures (M28-09): the not-found page, the mark, the picture a
// shared link shows, and the icons and banner of one page.
test("an unknown address shows the not-found picture", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page.getByTestId("not-found").getByRole("img", { name: /rope bridge/ })).toBeVisible();
});

test("the home page has the mark, its icon and a share picture that load", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.locator(".brand img.mark")).toHaveJSProperty("naturalWidth", 96);
  for (const [selector, attribute] of [
    ['link[rel="icon"]', "href"],
    ['meta[property="og:image"]', "content"],
  ] as const) {
    const url = (await page.locator(selector).first().getAttribute(attribute)) ?? "";
    const got = await request.get(new URL(url, page.url()).pathname);
    expect(got.status()).toBe(200);
    expect(got.headers()["content-type"]).toMatch(/^image\//);
  }
});

test("every banner and icon on the talents page loads", async ({ page }) => {
  await page.goto("/characters");
  const href = await page.locator('a[href^="/c/"]').first().getAttribute("href");
  const id = /^\/c\/([^/?#]+)/.exec(href ?? "")?.[1] ?? "";
  await page.goto(`/c/${id}/talents`);
  const pictures = page.locator('img[src^="/art/banner-"], img[src^="/art/goal-"], img[src^="/art/icon-"]');
  await expect(pictures.first()).toBeAttached();
  for (const picture of await pictures.all()) {
    await expect.poll(() => picture.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  }
});
