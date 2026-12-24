import { expect, test } from "@playwright/test";

import { signIn, startStandIn, type StandIn } from "./standin";

// A read request's answer reaches the page in a real browser (M30-29): the
// poll once called fetch as a method and every look threw, unseen by unit
// tests that hand the poll a stand-in `fetch`.

const REQUEST = "33333333-3333-4333-8333-333333333333";

let standIn: StandIn;

test.beforeAll(async () => {
  standIn = await startStandIn((table) => {
    if (table !== "requests") return [];
    const later = new Date(Date.now() + 86_400_000).toISOString();
    return [
      {
        id: REQUEST,
        status: "answered",
        result: { words: "constructed answer" },
        reason: null,
        expires_at: later,
        answered_at: new Date().toISOString(),
      },
    ];
  });
});

test.afterAll(async () => {
  await standIn.close();
});

test("the Explorer shows the answer", async ({ page, context }) => {
  await signIn(page, context, standIn.origin);
  await page.goto(`${standIn.origin}/explorer`);
  await page.getByTestId("explorer-explain").waitFor();
  await page.getByTestId("explorer-path").fill("WTF/Config.wtf");
  await page.getByTestId("explorer-explain").click();
  await expect(page.getByTestId("request-result")).toContainText("constructed answer", { timeout: 20_000 });
});

test("Share strings shows the answer", async ({ page, context }) => {
  await signIn(page, context, standIn.origin);
  await page.goto(`${standIn.origin}/addons/share`);
  await page.getByTestId("share-first").fill("abcdefgh12345678");
  await page.getByTestId("share-show").click();
  await expect(page.getByTestId("request-result")).toContainText("constructed answer", { timeout: 20_000 });
});

test("an empty path lists the settings folder, without descriptions", async ({ page, context }) => {
  await signIn(page, context, standIn.origin);
  await page.goto(`${standIn.origin}/explorer`);
  const sent = page.waitForRequest((r) => r.method() === "POST" && (r.postData() ?? "").includes('"tree"'));
  await page.getByTestId("explorer-list").click();
  expect((await sent).postData()).toContain('"path":"WTF","explain":false');
});
