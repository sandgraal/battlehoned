import { expect, test, type Page } from "@playwright/test";

// Your own pictures on the character page (M27-06), on the built app in demo
// mode. The art routes are answered locally: nothing reaches Supabase
// (ADR-0012). The picture is a constructed 1 x 1 PNG.

const PAGE = "/c/sandgraal-rizzen";
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const ID = "00000000-0000-4000-8000-000000000001";

test.beforeEach(async ({ page, baseURL }) => {
  const own = new URL(baseURL ?? "").origin;
  await page.route(
    (url) => url.origin !== own,
    (route) => route.abort(),
  );
});

async function openPictures(page: Page) {
  await page.goto(PAGE);
  await page.getByTestId("art-toggle").click();
}

test("the panel is closed on arrival, and the keyboard opens and closes it", async ({ page }) => {
  await page.goto(PAGE);
  const toggle = page.getByTestId("art-toggle");
  await expect(toggle).toContainText("Your pictures");
  await expect(page.getByTestId("art-note")).toBeHidden();
  await expect(page.getByTestId("art-file")).toBeHidden();
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("art-file")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("art-file")).toBeHidden();
});

test("the panel says what happens to a picture, and starts empty", async ({ page }) => {
  await openPictures(page);
  await expect(page.getByTestId("art-manager")).toBeVisible();
  await expect(page.getByTestId("art-note")).toContainText("removes its camera and location data");
  await expect(page.getByTestId("art-shows")).toContainText("the Background picture pinned to this character");
  await expect(page.getByTestId("art-banner")).toHaveCount(0);
  await expect(page.getByTestId("art-empty")).toBeVisible();
});

test("a file that is not a picture is refused before anything is sent", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/art")) sent.push(r.url());
  });
  await openPictures(page);
  await page
    .getByTestId("art-file")
    .setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(page.getByTestId("art-problem")).toContainText("not a PNG, JPEG or WebP");
  expect(sent).toEqual([]);
});

test("an upload shows the stored result", async ({ page }) => {
  await page.route("**/api/art", async (route) => {
    const length = Number(route.request().headers()["content-length"] ?? "0");
    if (length > 100) {
      await route.fulfill({ status: 413, contentType: "application/json", body: '{"error":"too-large"}' });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ picture: { id: ID, url: `${new URL(page.url()).origin}/mock-art.png` }, width: 1, height: 1 }),
    });
  });
  await page.route("**/mock-art.png", (route) => route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }));
  await openPictures(page);
  await page.getByTestId("art-file").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PIXEL });
  await expect(page.getByTestId("art-preview")).toContainText("re-encoded");
  await expect(page.getByTestId("art-item")).toHaveCount(1);
});

test("pinning posts the slot, level and this character, and unpinning and removing post theirs", async ({ page }) => {
  const posted: { url: string; body: unknown }[] = [];
  await page.route("**/api/art", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ picture: { id: ID, url: "data:image/png;base64," + PIXEL.toString("base64") }, width: 1, height: 1 }),
    }),
  );
  await page.route("**/api/art/*", async (route) => {
    posted.push({ url: new URL(route.request().url()).pathname, body: route.request().postDataJSON() });
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  await openPictures(page);
  await page.getByTestId("art-file").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PIXEL });
  await expect(page.getByTestId("art-pin-form")).toBeVisible();
  await page.getByTestId("art-slot").selectOption("hero");
  await page.getByTestId("art-level").selectOption("install");
  await page.getByTestId("art-pin").click();
  await page.getByTestId("art-remove").click();
  await expect.poll(() => posted.length).toBe(2);
  expect(posted[0]?.url).toBe("/api/art/pin");
  expect(posted[0]?.body).toMatchObject({ picture: ID, slot: "hero", level: "install" });
  expect(posted[0]?.body).toHaveProperty("characterId");
  expect(posted[1]).toEqual({ url: "/api/art/remove", body: { picture: ID } });
});

test("a refused pin shows a fixed sentence", async ({ page }) => {
  await page.route("**/api/art", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ picture: { id: ID, url: "data:image/png;base64," + PIXEL.toString("base64") }, width: 1, height: 1 }),
    }),
  );
  await page.route("**/api/art/pin", (route) =>
    route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"signed-out"}' }),
  );
  await openPictures(page);
  await page.getByTestId("art-file").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PIXEL });
  await page.getByTestId("art-pin").click();
  await expect(page.getByTestId("art-problem")).toContainText("Sign in");
  await expect(page.getByTestId("art-problem")).toContainText("earlier pin may have been removed");
});

const ID2 = "00000000-0000-4000-8000-000000000002";

/** Answer uploads with these ids in turn, and record every pin and remove call. */
async function stubArt(page: import("@playwright/test").Page, ids: string[], removeStatus = 200) {
  const posted: { url: string; body: Record<string, unknown> }[] = [];
  let n = 0;
  await page.route("**/api/art", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        picture: { id: ids[n++] ?? ID, url: "data:image/png;base64," + PIXEL.toString("base64") },
        width: 1,
        height: 1,
      }),
    }),
  );
  await page.route("**/api/art/*", async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    posted.push({ url: new URL(route.request().url()).pathname, body });
    const failed = route.request().url().endsWith("/remove") && removeStatus !== 200;
    await route.fulfill({
      status: failed ? removeStatus : 200,
      contentType: "application/json",
      body: failed ? '{"error":"unavailable"}' : "{}",
    });
  });
  return posted;
}

const upload = (page: import("@playwright/test").Page) =>
  page.getByTestId("art-file").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PIXEL });

test("uploading then removing leaves no preview and no Remove button", async ({ page }) => {
  await stubArt(page, [ID]);
  await openPictures(page);
  await upload(page);
  await expect(page.getByTestId("art-preview")).toBeVisible();
  await page.getByTestId("art-remove").click();
  await expect(page.getByTestId("art-preview")).toHaveCount(0);
  await expect(page.getByTestId("art-remove")).toHaveCount(0);
  await expect(page.getByTestId("art-empty")).toBeVisible();
});

test("a failed removal keeps the picture and its preview", async ({ page }) => {
  await stubArt(page, [ID], 502);
  await openPictures(page);
  await upload(page);
  await page.getByTestId("art-remove").click();
  await expect(page.getByTestId("art-problem")).toContainText("could not be saved");
  await expect(page.getByTestId("art-preview")).toBeVisible();
  await expect(page.getByTestId("art-remove")).toHaveCount(1);
});

test("removing the chosen picture, the next pin names a picture that is left", async ({ page }) => {
  const posted = await stubArt(page, [ID, ID2]);
  await openPictures(page);
  await upload(page);
  await upload(page);
  await expect(page.getByTestId("art-item")).toHaveCount(2);
  // The second upload is chosen and listed first; remove it.
  await page.getByTestId("art-remove").first().click();
  await expect(page.getByTestId("art-item")).toHaveCount(1);
  await page.getByTestId("art-pin").click();
  await expect.poll(() => posted.filter((p) => p.url === "/api/art/pin").length).toBe(1);
  expect(posted.find((p) => p.url === "/api/art/pin")?.body).toMatchObject({ picture: ID });
});
