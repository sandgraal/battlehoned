import { expect, test, type Page } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// The setup page (M30-03) on the built app in demo mode: `/sync` shows the
// same panel as `/me`, with a made-up site. The code and the look at the
// player's computers are answered by the test itself (ADR-0012); the clock
// stands in for the wait.

test.use({ storageState: POSIX_KEPT });

const CODE = `wli_${"0a".repeat(32)}`;
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

/** Answers the code, and the looks one after the other (the last one stays). */
async function mock(page: Page, looks: { devices: string[]; sent: string[] }[]) {
  const seen: string[] = [];
  let asked = 0;
  await page.route("**/api/account/login-code", (route) => route.fulfill({ status: 200, json: { code: CODE } }));
  await page.route("**/api/account/connection", (route) => {
    const body = looks[Math.min(asked, looks.length - 1)];
    asked += 1;
    return route.fulfill({ status: 200, json: body });
  });
  page.on("request", (r) => {
    seen.push(r.url());
  });
  return { seen, asked: () => asked };
}

const WAITING = { devices: [A], sent: [A] };
const CONNECTED = { devices: [A, B], sent: [A] };
const SENT = { devices: [A, B], sent: [A, B] };

async function makeLine(page: Page) {
  await page.clock.install();
  await page.goto("/sync");
  await page.getByTestId("make-code").click();
  await expect(page.getByTestId("setup-line").getByTestId("local-command")).toBeVisible();
}

/** Runs the clock until the page shows `state`. */
async function until(page: Page, state: string, ms = 6_000) {
  await expect(async () => {
    await page.clock.runFor(ms);
    await expect(page.getByTestId("connect-state")).toHaveAttribute("data-state", state, { timeout: 500 });
  }).toPass();
}

test("the steps name the system's terminal, and the switch changes them", async ({ page }) => {
  await page.goto("/sync");
  await expect(page.getByTestId("connect-close")).toContainText("Close World of Warcraft");
  await expect(page.getByTestId("terminal-posix")).toContainText("Command and Space");
  await page.getByTestId("connect-terminal").getByTestId("shell-powershell").check();
  await expect(page.getByTestId("terminal-windows")).toContainText("type PowerShell");
  await expect(page.getByTestId("terminal-posix")).toHaveCount(0);
  await page.getByTestId("connect-terminal").getByTestId("shell-posix").check();
  await expect(page.getByTestId("terminal-posix")).toBeVisible();
  expect(await page.content()).not.toMatch(/twink/i);
});

test("the waiting and connected states show by themselves, then the first data", async ({ page }) => {
  const m = await mock(page, [WAITING, WAITING, CONNECTED, CONNECTED, SENT]);
  await makeLine(page);
  await expect(page.getByTestId("connect-state")).toHaveAttribute("data-state", "waiting");
  await expect(page.getByTestId("connect-state")).toContainText("Waiting for your computer");
  await until(page, "connected");
  await expect(page.getByTestId("connect-state")).toContainText("Your computer is connected");
  await until(page, "sent");
  await expect(page.getByTestId("connect-state")).toContainText("first data has arrived");
  // Done: it asks no more.
  const asked = m.asked();
  await page.clock.runFor(120_000);
  expect(m.asked()).toBe(asked);
  // Neither the code nor the line was ever in an address.
  expect(m.seen.filter((u) => /wli_|wls1/.test(u))).toEqual([]);
});

test("a computer that was already connected is not taken for the new one", async ({ page }) => {
  await mock(page, [WAITING]);
  await makeLine(page);
  await page.clock.runFor(60_000);
  await expect(page.getByTestId("connect-state")).toHaveAttribute("data-state", "waiting");
});

test("it looks gently, not while the page is hidden, and stops when the line expires", async ({ page }) => {
  const m = await mock(page, [WAITING]);
  await makeLine(page);
  await page.clock.runFor(60_000);
  // At most one look every five seconds, the first minute included.
  expect(m.asked()).toBeLessThanOrEqual(1 + 13);
  const hide = (state: "hidden" | "visible") =>
    page.evaluate((s) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => s });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await hide("hidden");
  const asked = m.asked();
  await page.clock.runFor(10 * 60_000);
  expect(m.asked()).toBe(asked);
  await hide("visible");
  await expect.poll(() => m.asked()).toBeGreaterThan(asked);
  // One jump past the day: the timer that is due then finds the line expired.
  await page.clock.fastForward(25 * 3_600_000);
  await expect(page.getByTestId("connect-state")).toHaveAttribute("data-state", "expired");
  const after = m.asked();
  await page.clock.runFor(3_600_000);
  expect(m.asked()).toBe(after);
});

test("Copy the line copies the whole command, for the chosen system", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await mock(page, [WAITING]);
  await makeLine(page);
  const shown = (await page.getByTestId("setup-line").getByTestId("local-command-text").textContent()) ?? "";
  await page.getByRole("button", { name: "Copy the command: Set up this computer" }).click();
  const posix = await page.evaluate(() => navigator.clipboard.readText());
  expect(posix).toBe(shown);
  expect(posix).toMatch(
    /^command -v uv >\/dev\/null 2>&1 \|\| curl -LsSf https:\/\/astral\.sh\/uv\/install\.sh \| sh; export PATH="\$HOME\/\.local\/bin:\$PATH"; uv tool install --python 3\.12 --upgrade 'battlehoned\[tray\]>=0\.8\.0' && battlehoned setup 'wls1\.[A-Za-z0-9_-]+'$/,
  );
  expect(posix).not.toContain(CODE);
  await page.getByTestId("connect-terminal").getByTestId("shell-powershell").check();
  await page.getByRole("button", { name: "Copy the command: Set up this computer" }).click();
  const windows = await page.evaluate(() => navigator.clipboard.readText());
  expect(windows).toMatch(
    /^if \(-not \(Get-Command uv .*\) \{ powershell -ExecutionPolicy ByPass -c "irm https:\/\/astral\.sh\/uv\/install\.ps1 \| iex" \};/,
  );
  expect(windows).toMatch(/if \(\$\?\) \{ battlehoned setup 'wls1\.[A-Za-z0-9_-]+' \}$/);
});

test("the history note's button copies the setup line alone", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await mock(page, [WAITING]);
  await makeLine(page);
  await page.getByTestId("setup-prompt").locator("summary").click();
  await page.getByTestId("copy-line-alone").click();
  const alone = await page.evaluate(() => navigator.clipboard.readText());
  expect(alone).toMatch(/^wls1\.[A-Za-z0-9_-]+$/);
  expect(await page.getByTestId("setup-line").getByTestId("local-command-text").textContent()).toContain(`'${alone}'`);
});

test("stays inside the window, with the line shown", async ({ page }) => {
  await mock(page, [WAITING]);
  await makeLine(page);
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const shell of ["shell-posix", "shell-powershell"]) {
      await page.getByTestId("connect-terminal").getByTestId(shell).check();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${width}px ${shell}`).toBeLessThanOrEqual(1);
    }
  }
});
