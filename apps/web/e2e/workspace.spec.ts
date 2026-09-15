import { expect, test } from "@playwright/test";

test.describe("workspace shell", () => {
  test("creates, renames, trashes and restores a creation", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Open your workspace" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Workspace" })).toBeVisible();
    await expect(page.getByTestId("tree-empty")).toBeVisible();

    // Create
    await page.getByTestId("create-kind").selectOption("sequence");
    await page.getByTestId("create-name").fill("Ret single-target");
    await page.getByTestId("create-submit").click();

    const tree = page.getByTestId("collections-tree");
    await expect(tree.getByText("Ret single-target")).toBeVisible();
    await expect(
      page.getByTestId("tree-group").filter({ has: page.getByText("Sequences") }),
    ).toHaveCount(1);

    // Rename
    await page.getByRole("button", { name: "Rename Ret single-target" }).click();
    await page.getByLabel("New name for Ret single-target").fill("Ret cleave");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(tree.getByText("Ret cleave")).toBeVisible();

    // Soft-delete hides it, trash shows it
    await page.getByRole("button", { name: "Move Ret cleave to trash" }).click();
    await expect(page.getByTestId("collections-tree")).toHaveCount(0);
    await expect(page.getByTestId("trash").getByText("Ret cleave")).toBeVisible();

    // Restore brings it back
    await page.getByRole("button", { name: "Restore Ret cleave" }).click();
    await expect(page.getByTestId("collections-tree").getByText("Ret cleave")).toBeVisible();
    await expect(page.getByTestId("trash")).toHaveCount(0);
  });
});
