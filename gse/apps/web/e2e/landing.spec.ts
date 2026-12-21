import { expect, test } from "@playwright/test";

test.describe("landing page", () => {
  test("lists all 40 specialization rows, grouped by class", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1, name: "GSE-Architect" })).toBeVisible();

    const rows = page.getByTestId("spec-row");
    await expect(rows).toHaveCount(40);
    await expect(page.getByTestId("class-group")).toHaveCount(13);
    await expect(page.getByTestId("spec-count")).toHaveText("40");

    await expect(rows.filter({ hasText: "Retribution Paladin" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "Augmentation Evoker" })).toHaveCount(1);
  });

  test("is honest about what GSE cannot do", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText(/cannot read buffs, cooldowns, resources/i)).toBeVisible();
  });

  test("makes no false capability or account claim", async ({ page }) => {
    await page.goto("/");
    const body = page.locator("body");
    // The stale scaffold copy is gone: the editor/validator/wizard have shipped.
    await expect(body).not.toContainText(/arrive with M1/i);
    // The contradicted account claim is gone: character import does reach Blizzard.
    await expect(body).not.toContainText(/nothing.*talks to.*your Blizzard account/i);
  });

  test("has a persistent nav that links landing to workspace and back", async ({ page }) => {
    await page.goto("/");

    const nav = page.getByRole("navigation", { name: "Primary" });
    await expect(nav).toBeVisible();

    await nav.getByRole("link", { name: "Workspace" }).click();
    await expect(page).toHaveURL(/\/workspace$/);
    await expect(page.getByRole("heading", { level: 1, name: "Workspace" })).toBeVisible();

    // The nav persists on /workspace and links home.
    await expect(nav).toBeVisible();
    await nav.getByRole("link", { name: "Home" }).click();
    await expect(page).not.toHaveURL(/\/workspace$/);
    await expect(page.getByRole("heading", { level: 1, name: "GSE-Architect" })).toBeVisible();
  });
});
