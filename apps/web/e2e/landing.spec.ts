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
});
