// Probe from review of m31/18-stay-signed-in; reproduces "Switch character" on the
// signed-in home page leaving the page on the character played last: the router's
// prefetch of `/?c=<id>` is answered through the next.config.ts rewrite (proxy.ts
// no longer sees prefetches) without the character, and the click shows it. On
// main (32be9c1a) both tests pass. Every row is constructed.
import { expect, test } from "@playwright/test";

import { signIn, startStandIn, type StandIn } from "../e2e/standin";

const PLAYER = "99999999-9999-4999-8999-999999999999";
const OLD = "00000001-0000-4000-8000-000000000000";
const LAST = "00000002-0000-4000-8000-000000000000";
const who = (id: string, name: string, level: number, snapshot_at: string) => ({
  id,
  player_id: PLAYER,
  name,
  realm: "Testrealm",
  region: "us",
  class_name: "WARLOCK",
  level,
  snapshot_at,
});
const characters = [who(OLD, "Aaron", 2, "2026-12-01T10:00:00Z"), who(LAST, "Zed", 38, "2026-12-23T10:00:00Z")];

let site: StandIn;
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  site = await startStandIn((table) => (table === "characters" ? characters : []));
});
test.afterAll(async () => {
  await site.close();
});

test("positive control: loading `/?c=` in full opens that character", async ({ page, context }) => {
  await signIn(page, context, site.origin);
  await page.goto(`${site.origin}/?c=${OLD}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Aaron");
});

test("Switch character opens the character picked", async ({ page, context }) => {
  await signIn(page, context, site.origin);
  await page.goto(`${site.origin}/`);
  await expect(page.locator('div[hidden][id^="S:"]')).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Zed");
  await page.getByText("Switch character").click();
  await page.getByTestId("home-switch").getByRole("link", { name: /Aaron/ }).click();
  await expect(page).toHaveURL(`${site.origin}/?c=${OLD}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Aaron");
});
