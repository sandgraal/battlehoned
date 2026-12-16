import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// Addons actions and the sv merge form (M27-19), on the built app in demo
// mode (nobody is signed in, so Apply on my PC is not drawn and every action
// shows its command). The plan bodies are held to syncplan by
// tests/unit/addons-actions.test.tsx.

test.use({ storageState: POSIX_KEPT });

test("an update's Pin comes with its Unpin command", async ({ page }) => {
  await page.goto("/addons");
  await page.getByTestId("addon-views-updates").click();
  const updates = page.getByTestId("section-updates");
  const pin = updates.getByText(/^Pin .* at its version instead$/).first();
  await expect(pin).toBeVisible();
  const unpin = updates.locator("li", { hasText: /^Unpin / }).first();
  await expect(unpin.getByTestId("local-command-text")).toContainText(
    "addons pin --off",
  );
  await expect(page.getByTestId("apply-on-pc")).toHaveCount(0);
});

test("the merge page is a form, not a placeholder", async ({ page }) => {
  await page.goto("/addons/merge");
  await expect(page.getByTestId("placeholder")).toHaveCount(0);
  await expect(page.getByTestId("merge-form")).toBeVisible();
  await expect(page.getByTestId("merge-show")).toBeDisabled();
});

test("a merge shows the whole change and its command before anything is queued", async ({
  page,
}) => {
  await page.goto("/addons/merge");
  await page.getByTestId("merge-character").fill("Rizzen/Sandgraal");
  await page.getByTestId("merge-file").fill("Details.lua");
  await page.getByTestId("merge-sourceCharacter").fill("Rizzen/Other");
  await page.getByTestId("merge-take").selectOption("theirs");
  await page.getByTestId("merge-show").click();
  const body = await page.getByTestId("merge-body").innerText();
  expect(JSON.parse(body)).toEqual({
    character: "Rizzen/Sandgraal",
    file: "Details.lua",
    source_character: "Rizzen/Other",
    source_snapshot: null,
    base: null,
    keys: [],
    replace: false,
    take: "theirs",
  });
  await expect(page.getByTestId("merge-preview")).toContainText(
    "sv merge --into=Rizzen/Sandgraal --from=Rizzen/Other --take=theirs -- Details.lua",
  );
  await expect(page.getByTestId("apply-on-pc")).toHaveCount(0);
});

test("a merge the plan would refuse names the problem and cannot be shown", async ({
  page,
}) => {
  await page.goto("/addons/merge");
  await page.getByTestId("merge-character").fill("Rizzen/Sandgraal");
  await page.getByTestId("merge-file").fill("../Details.lua");
  await expect(page.getByTestId("merge-problems")).toContainText(
    "no folder, drive or stream",
  );
  await expect(page.getByTestId("merge-show")).toBeDisabled();
  await page.getByTestId("merge-file").fill("Details.lua");
  await page.getByTestId("merge-source").selectOption("keys");
  await expect(page.getByTestId("merge-problems")).toContainText(
    "at least one key",
  );
  await page.getByTestId("merge-keys").fill("A.x=B.x");
  await expect(page.getByTestId("merge-show")).toBeEnabled();
  await page.getByTestId("merge-replace").check();
  await page.getByTestId("merge-source").selectOption("snapshot");
  await page
    .getByTestId("merge-sourceSnapshot")
    .fill("20261214T070233.343067Z-d08d8161");
  await page.getByTestId("merge-base").fill("20261214T070246.534340Z-fbb39228");
  await expect(page.getByTestId("merge-problems")).toContainText(
    "Replace does not go with a base",
  );
  await expect(page.getByTestId("merge-show")).toBeDisabled();
});

test("a realm folder with a space survives typing", async ({ page }) => {
  await page.goto("/addons/merge");
  await page.getByTestId("merge-character").pressSequentially("Area 52/Brakkazul");
  await expect(page.getByTestId("merge-character")).toHaveValue("Area 52/Brakkazul");
  await page.getByTestId("merge-file").fill("Details.lua");
  await page.getByTestId("merge-sourceCharacter").pressSequentially("Area 52/Other");
  await expect(page.getByTestId("merge-sourceCharacter")).toHaveValue("Area 52/Other");
  await page.getByTestId("merge-show").click();
  expect(JSON.parse(await page.getByTestId("merge-body").innerText())).toMatchObject({
    character: "Area 52/Brakkazul",
    source_character: "Area 52/Other",
  });
});
