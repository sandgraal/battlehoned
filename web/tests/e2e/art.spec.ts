import { expect, test } from "@playwright/test";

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

test("the panel says what happens to a picture, and starts empty", async ({ page }) => {
  await page.goto(PAGE);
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
  await page.goto(PAGE);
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
  await page.goto(PAGE);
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
  await page.goto(PAGE);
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
  await page.goto(PAGE);
  await page.getByTestId("art-file").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PIXEL });
  await page.getByTestId("art-pin").click();
  await expect(page.getByTestId("art-problem")).toContainText("Sign in");
  await expect(page.getByTestId("art-problem")).toContainText("earlier pin may have been removed");
});
