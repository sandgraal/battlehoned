import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// The site's Economy page at parity with the local tab (M27-16), on the built
// app with the constructed demo rows. No test reaches a live service.

test.use({ storageState: POSIX_KEPT });

test("economy: open an item's chart from the list, and ask for one it does not hold", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(m.text());
  });
  await page.goto("/economy");
  await expect(page.getByRole("region", { name: "Sync from Auctionator" })).toContainText("uv run wowlab market sync");
  await expect(page.getByTestId("apply-on-pc")).toHaveCount(0);

  await page.getByTestId("item-links").getByRole("link", { name: "Chart of item 2592" }).click();
  await expect(page).toHaveURL(/[?&]item=2592\b/);
  await expect(page.getByTestId("item-chart")).toHaveAccessibleName(/^item 2592, lowest price over 15 days/);
  await expect(page.getByTestId("item-found").locator("tbody tr")).toHaveCount(15);

  await page.getByRole("textbox", { name: /Item number/ }).fill("999999");
  await page.getByRole("button", { name: "Show its history" }).click();
  await expect(page.getByTestId("item-missing")).toContainText("uv run wowlab market history -- 999999");

  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
  expect(problems).toEqual([]);
});
