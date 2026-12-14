import { expect, test } from "@playwright/test";

import raw from "../../fixtures/matches.json";

// The share card and the live panel (M26-08), on the built app in demo mode.

interface FixtureMatch {
  match_id: string;
  status: string;
}

const matches = raw as FixtureMatch[];
const finalMatch = matches.find((m) => m.status === "final");
const provisionalMatch = matches.find((m) => m.status === "provisional");
if (!finalMatch || !provisionalMatch) throw new Error("fixtures need a final and a provisional match");

for (const match of [finalMatch, provisionalMatch]) {
  test(`/r/${match.match_id} has an og:image whose route returns a PNG`, async ({ page, request }) => {
    await page.goto(`/r/${match.match_id}`);
    const meta = page.locator('meta[property="og:image"]');
    await expect(meta).toHaveCount(1);
    const content = await meta.getAttribute("content");
    expect(content).toBeTruthy();
    const url = new URL(content ?? "");
    expect(url.pathname).toContain(`/r/${match.match_id}/opengraph-image`);
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute("content", "1200");
    await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute("content", "630");
    await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute("content", /own figures/);

    // Fetched from this server, whatever origin the meta names.
    const res = await request.get(url.pathname + url.search);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("image/png");
    const body = await res.body();
    expect(body.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  });
}

test("an unknown recap's image route answers 404 with a PNG", async ({ request }) => {
  const res = await request.get("/r/no-such-recap/opengraph-image");
  expect(res.status()).toBe(404);
  expect(res.headers()["content-type"]).toBe("image/png");
});

test("/me in demo mode says live updates are off and opens no socket", async ({ page }) => {
  const sockets: string[] = [];
  page.on("websocket", (ws) => sockets.push(ws.url()));
  await page.goto("/me");
  await expect(page.getByTestId("live-off")).toHaveAttribute("data-reason", "demo");
  await expect(page.getByTestId("live-off")).toContainText("Live updates are off in demo mode");
  await expect(page.getByTestId("live-state")).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  expect(sockets.filter((u) => /supabase/.test(u))).toEqual([]);
});

test("/me is sent private, no-store", async ({ request }) => {
  const res = await request.get("/me");
  expect(res.headers()["cache-control"]).toBe("private, no-store");
});
