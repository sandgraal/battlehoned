import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// Live (M27-11) on the built app, in demo mode. The push is mocked: the page
// polls `/live/feed`, which the test answers itself with a constructed match
// (ADR-0012); Playwright's clock stands in for the wait.

test.use({ storageState: POSIX_KEPT });

const match = {
  id: "demo-constructed",
  match_id: "constructed-1",
  status: "provisional",
  map: "Arathi Basin",
  bracket: "20-29",
  result: "unknown",
  started_at: "2026-12-14T11:00:00Z",
  duration_s: 600,
  stats: { damage: 1000, healing: 0, killing_blows: 1, deaths: 2 },
  player: null,
};

test("live: the demo's newest match is provisional, with the log's recap", async ({ page }) => {
  const res = await page.goto("/live");
  expect(res?.status()).toBe(200);
  expect(res?.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByTestId("live-match")).toHaveAttribute("data-status", "provisional");
  await expect(page.getByTestId("live-provisional")).toContainText("Provisional");
  await expect(page.getByTestId("live-recap-none")).toContainText("show no match");
  const feed = await page.request.get("/live/feed");
  expect(feed.headers()["cache-control"]).toBe("private, no-store");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("live: a pushed match shows as provisional, then as final", async ({ page }) => {
  let status = "provisional";
  await page.route("**/live/feed", (route) =>
    route.fulfill({ json: { match: { ...match, status }, recap: { kind: "not-synced" } } }),
  );
  await page.clock.install();
  await page.goto("/live");
  // The poll's timer is set once the page has hydrated, which may be after a
  // first advance of the clock; and each next timer only after the previous
  // answer is read. So the clock is advanced until the page shows the answer.
  await expect(async () => {
    await page.clock.runFor(16_000);
    await expect(page.getByTestId("live-match")).toContainText("Arathi Basin", { timeout: 1_000 });
  }).toPass();
  await expect(page.getByTestId("live-match")).toHaveAttribute("data-status", "provisional");
  await expect(page.getByTestId("empty-report")).toContainText("Not synced yet");
  status = "final";
  await expect(async () => {
    await page.clock.runFor(16_000);
    await expect(page.getByTestId("live-match")).toHaveAttribute("data-status", "final", { timeout: 1_000 });
  }).toPass();
  await expect(page.getByTestId("live-provisional")).toHaveCount(0);
});

test("live: a failed check says so and keeps what it had", async ({ page }) => {
  await page.route("**/live/feed", (route) => route.fulfill({ status: 502, json: { error: "unavailable" } }));
  await page.clock.install();
  await page.goto("/live");
  await expect(async () => {
    await page.clock.runFor(16_000);
    await expect(page.getByTestId("live-state")).toHaveAttribute("data-state", "reconnecting", { timeout: 1_000 });
  }).toPass();
  await expect(page.getByTestId("live-match")).toBeVisible();
});
