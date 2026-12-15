import { expect, test } from "@playwright/test";

// Read requests from the site (M27-24 to M27-26), on the built app in demo
// mode: nobody is signed in, and no request leaves this machine (ADR-0012).

test.beforeEach(async ({ page, baseURL }) => {
  const own = new URL(baseURL ?? "").origin;
  await page.route(
    (url) => url.origin !== own,
    (route) => route.abort(),
  );
});

test("/explorer asks for a sign-in and holds no placeholder", async ({ page }) => {
  await page.goto("/explorer");
  await expect(page.getByTestId("explorer-page")).toBeVisible();
  await expect(page.getByTestId("signed-out")).toContainText("Sign in");
  await expect(page.getByTestId("placeholder")).toHaveCount(0);
  await expect(page.getByTestId("explorer")).toHaveCount(0);
});

test.describe("share strings", () => {
  async function paste(page: import("@playwright/test").Page, text: string) {
    await page.goto("/addons/share");
    await page.getByTestId("share-first").fill(text);
  }

  test("a non-printable string is refused before anything is queued", async ({ page }) => {
    const posted: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/requests")) posted.push(r.url());
    });
    await paste(page, "abcdefgh\tijkl");
    await page.getByTestId("share-show").click();
    await expect(page.getByTestId("share-problem")).toContainText("printable ASCII");
    expect(posted).toEqual([]);
  });

  test("an over-long string is refused", async ({ page }) => {
    await paste(page, "a".repeat(131073));
    await page.getByTestId("share-show").click();
    await expect(page.getByTestId("share-problem")).toContainText("too long");
  });

  test("a good string needs a sign-in, and nothing is sent", async ({ page }) => {
    const posted: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/requests")) posted.push(r.url());
    });
    await paste(page, "abcdefgh12345678");
    await page.getByTestId("share-show").click();
    await expect(page.getByTestId("share-problem")).toContainText("Sign in");
    await expect(page.getByTestId("share-keep-box")).toHaveCount(0);
    expect(posted).toEqual([]);
  });

  test("says read requests are off until turned on", async ({ page }) => {
    await page.goto("/addons/share");
    await expect(page.getByTestId("request-opt-in")).toContainText("wowlab sync requests on");
  });
});

test.describe("items", () => {
  test("a search with no Blizzard client says so, in the site's words", async ({ page }) => {
    await page.goto("/lookup/items?region=us&q=linen");
    await expect(page.getByTestId("items-not-configured")).toContainText("not configured");
    await expect(page.getByTestId("items-results")).toHaveCount(0);
  });

  test("a bad region or a short name is refused before any lookup", async ({ page }) => {
    await page.goto("/lookup/items?region=zz&q=linen");
    await expect(page.getByTestId("items-invalid")).toContainText("region");
    await page.goto("/lookup/items?region=us&q=a");
    await expect(page.getByTestId("items-invalid")).toContainText("2 to 60");
  });

  test("searching your PC needs an account", async ({ page }) => {
    await page.goto("/lookup/items");
    await expect(page.getByTestId("pc-search-signed-out")).toContainText("Sign in");
    await expect(page.getByTestId("placeholder")).toHaveCount(0);
  });
});
