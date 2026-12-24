import { expect, test } from "@playwright/test";

import { POSIX_KEPT } from "./shell";
import { signIn, startStandIn } from "./standin";

// Backups actions (M27-20), on the built app in demo mode: nobody is signed
// in, so Apply on my PC is not drawn and each action shows its command.

test.use({ storageState: POSIX_KEPT });

const ID = "20261214T070233.343067Z-d08d8161";
const OTHER = "20261214T070246.534340Z-fbb39228";
const LISTING = {
  id: ID,
  entries: [
    { path: "WTF/Config.wtf", kind: "file" },
    { path: "Interface/AddOns/Questie/Questie.toc", kind: "file" },
    { path: "Interface/AddOns/Link", kind: "symlink" },
    { path: "../outside", kind: "file" },
  ],
};

test("shows the verify status, the profiles and the command-line-only commands", async ({
  page,
}) => {
  await page.goto("/backups");
  await page.getByTestId("fold-health").locator("> summary").click();
  await expect(page.getByTestId("verify-ok")).toContainText(
    "2 backups and 27 stored files checked out",
  );
  await expect(page.getByTestId("profile-item")).toHaveCount(1);
  await expect(page.getByTestId("profile-item")).toContainText("constructed");
  const only = page.getByTestId("cli-only-item");
  await expect(only).toHaveCount(3);
  await expect(only.nth(0)).toContainText("battlehoned snap rm");
  await expect(only.nth(1)).toContainText("battlehoned snap export");
  await expect(only.nth(2)).toContainText("battlehoned snap import");
});

test("signed out, take a backup says what is missing and shows no form", async ({ page }) => {
  await page.goto("/backups");
  const box = page.getByTestId("take-backup");
  await expect(box.getByTestId("take-needs")).toContainText("to back up from here");
  await expect(box.getByRole("link", { name: "Sign in and set up your computer" })).toHaveAttribute("href", "/me#setup");
  await expect(box.getByTestId("take-message")).toHaveCount(0);
  await expect(box.getByTestId("take-screenshots")).toHaveCount(0);
  await expect(box.getByTestId("local-command-text")).toHaveText(/snap create$/);
});

test("signed in, take a backup carries the note into the command, and refuses a reserved one", async ({
  page,
  context,
}) => {
  const standIn = await startStandIn(() => []);
  try {
    await signIn(page, context, standIn.origin);
    await page.goto(`${standIn.origin}/backups`);
    const box = page.getByTestId("take-backup");
    await box.getByTestId("take-message").fill("before raid");
    await box.getByTestId("take-screenshots").check();
    await expect(box.getByTestId("local-command-text").first()).toContainText(
      "snap create '--message=before raid' --screenshots",
    );
    await box.getByTestId("take-message").fill("profile:x");
    await expect(box.getByTestId("take-bad")).toBeVisible();
  } finally {
    await standIn.close();
  }
});

test("undo with no recorded change is the command alone", async ({ page }) => {
  await page.goto("/backups");
  await expect(page.getByTestId("undo-last")).toContainText("Nothing to undo");
  await expect(
    page.getByTestId("undo-last").getByTestId("local-command-text"),
  ).toContainText("battlehoned undo");
});

test("restore offers only the paths in the pasted listing", async ({
  page,
}) => {
  await page.goto("/backups");
  await page.getByTestId("fold-partial").locator("> summary").click();
  const form = page.getByTestId("restore-form");
  await form.getByTestId("restore-snapshot").selectOption(ID);
  // Nothing picked: no command and no button, so this form never restores a whole snapshot.
  await expect(form.getByTestId("restore-pick")).toBeVisible();
  await expect(form.getByTestId("local-command-text")).toHaveCount(0);
  await expect(form.getByTestId("plan-action")).toHaveCount(0);
  await expect(form).not.toContainText("All of it");
  await expect(form.getByTestId("restore-path")).toHaveCount(0);

  // A listing of another snapshot offers nothing.
  await form
    .getByTestId("restore-listing")
    .fill(JSON.stringify({ ...LISTING, id: OTHER }));
  await expect(form.getByTestId("restore-listing-bad")).toContainText(
    "another backup",
  );
  await expect(form.getByTestId("restore-path")).toHaveCount(0);

  await form.getByTestId("restore-listing").fill(JSON.stringify(LISTING));
  const boxes = form.getByTestId("restore-path");
  await expect(boxes).toHaveCount(2);
  await expect(form.getByTestId("restore-path-list")).not.toContainText(
    "outside",
  );
  await expect(form.getByTestId("restore-path-list")).not.toContainText("Link");
  await expect(form.getByTestId("restore-listing-said")).toContainText(
    "2 files in the list; 2 others",
  );
  await boxes.nth(1).check();
  await expect(form.getByTestId("local-command-text").first()).toContainText(
    `snap restore --paths=Interface/AddOns/Questie/Questie.toc -- ${ID}`,
  );
  await form.getByTestId("restore-filter").fill("config");
  await expect(boxes).toHaveCount(1);
  await expect(form.getByTestId("apply-on-pc")).toHaveCount(0);
});

test("changing the snapshot clears the listing and the picks", async ({
  page,
}) => {
  await page.goto("/backups");
  await page.getByTestId("fold-partial").locator("> summary").click();
  const form = page.getByTestId("restore-form");
  await form.getByTestId("restore-snapshot").selectOption(ID);
  await form.getByTestId("restore-listing").fill(JSON.stringify(LISTING));
  await form.getByTestId("restore-path").first().check();
  await form.getByTestId("restore-snapshot").selectOption(OTHER);
  await expect(form.getByTestId("restore-listing")).toHaveValue("");
  await expect(form.getByTestId("plan-action")).toHaveCount(0);
  await expect(form.getByTestId("restore-path")).toHaveCount(0);
});
