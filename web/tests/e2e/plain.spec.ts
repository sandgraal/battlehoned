import { expect, test } from "@playwright/test";

// M31-02, M31-04: what My characters, the character page and Backups show a player, with
// everything on them opened: no placeholder badge, no project word, and no
// command outside a block titled "In a terminal".

/** Two capitals that are the game's own: a region. */
const REGIONS = ["US", "EU", "KR", "TW", "CN"];

// The keys page shows a command only once there is a change, and its sheet none (M31-03).
const NO_COMMANDS = ["/c/sandgraal-rizzen/keybinds", "/c/sandgraal-rizzen/keybinds/sheet"];

for (const path of ["/characters", "/c/sandgraal-rizzen", "/backups", ...NO_COMMANDS]) {
  test(`${path} shows no two-letter badge, project word or loose command`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const plan = page.getByTestId("plan-twink");
    if (await plan.count()) {
      await plan.click();
      for (const bracket of await page.getByTestId("bracket-choice").getByRole("radio").all()) await bracket.check();
    }
    const seen = await page.evaluate(() => {
      for (const d of document.querySelectorAll("details")) d.open = true;
      const badges = [...document.querySelectorAll("body *")]
        .filter((e) => e.children.length === 0)
        .map((e) => e.textContent.trim())
        .filter((t) => /^[A-Z]{2}$/.test(t));
      // Not the page speaking: the player's own note, and the advice packet (a file to copy to an assistant).
      const theirs = '[data-testid="note"] blockquote, [data-testid="slot-note"] blockquote, textarea, #more-assistant pre';
      for (const e of document.querySelectorAll<HTMLElement>(theirs)) e.style.display = "none";
      let terminals = 0;
      for (const d of document.querySelectorAll("details")) {
        if (d.querySelector(":scope > summary")?.textContent.trim() !== "In a terminal") continue;
        terminals += 1;
        d.style.display = "none";
      }
      return { badges, terminals, text: document.querySelector("main")?.innerText ?? "" };
    });
    expect(seen.badges.filter((b) => !REGIONS.includes(b))).toEqual([]);
    if (!NO_COMMANDS.includes(path)) expect(seen.terminals).toBeGreaterThan(0);
    expect(seen.text).not.toMatch(/_(retail|classic|forever|ptr|beta)[a-z_]*_/i);
    expect(seen.text).not.toMatch(/\b\d+\.\d+\.\d+\.\d{4,}\b/);
    expect(seen.text).not.toMatch(/bracket/i);
    expect(seen.text).not.toContain("Weights:");
    expect(seen.text).not.toMatch(/\$ |battlehoned (char|addon|state|sync|looks|companion|talents|binds|advise|setup|data|snap|profile)\b/);
    expect(seen.text).not.toMatch(/(^|\s)--[a-z]/);
    if (path === "/backups") expect(seen.text).not.toMatch(/snapshot|manifest|subtree/i);
  });
}

// M31-05: readiness and lookup. A build number is allowed inside "How this works" and nowhere else.
for (const path of [
  "/c/sandgraal-rizzen/readiness",
  "/search",
  "/search?q=questie",
  "/search/example",
  "/characters/listed/us/Constructed%20Example",
]) {
  test(`${path} shows no two-letter badge, project word or loose command`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const seen = await page.evaluate(() => {
      for (const d of document.querySelectorAll("details")) d.open = true;
      const badges = [...document.querySelectorAll("main *")]
        .filter((e) => e.children.length === 0)
        .map((e) => e.textContent.trim())
        .filter((t) => /^[A-Z]{2}$/.test(t));
      for (const d of document.querySelectorAll("details")) {
        if (d.querySelector(":scope > summary")?.textContent.trim() === "In a terminal") d.style.display = "none";
      }
      // Search's hits for the Commands pages are links named after a command, not commands to copy.
      for (const e of document.querySelectorAll<HTMLElement>('[data-testid="search-group"][data-group="Commands"]')) e.style.display = "none";
      const main = document.querySelector("main");
      const text = main?.innerText ?? "";
      for (const d of document.querySelectorAll<HTMLElement>("details.explain")) d.style.display = "none";
      return { badges, text, open: main?.innerText ?? "" };
    });
    expect(seen.badges.filter((b) => !REGIONS.includes(b))).toEqual([]);
    expect(seen.text).not.toMatch(/_(retail|classic|forever|ptr|beta)[a-z_]*_/i);
    expect(seen.open).not.toMatch(/\b\d+\.\d+\.\d+\.\d{4,}\b/);
    expect(seen.text).not.toMatch(/bracket/i);
    expect(seen.text).not.toContain("Weights:");
    expect(seen.text).not.toMatch(/\$ |battlehoned (char|addon|state|sync|looks|companion|talents|binds|advise|setup|data|lookup)\b/);
    expect(seen.text).not.toMatch(/(^|\s)--[a-z]/);
  });
}

// M31-08: a character whose computer has sent almost nothing. Each empty state is one sentence and a
// button; its commands are inside "In a terminal", and it uses no project word.
const FIRST_SYNC = "/c/sandgraal-rizzen-first-sync";

for (const path of ["", "/simc", "/timeline", "/talents", "/keybinds", "/keybinds/sheet", "/practice"].map((p) => FIRST_SYNC + p)) {
  test(`${path} says what is missing in plain words`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const states = await page.evaluate(() => {
      for (const d of document.querySelectorAll("details")) d.open = true;
      for (const d of document.querySelectorAll("details")) {
        // Removed, not hidden: in a tab that is not showing, innerText reads hidden text too.
        if (d.querySelector(":scope > summary")?.textContent.trim() === "In a terminal") d.remove();
      }
      return [...document.querySelectorAll<HTMLElement>('[data-testid^="not-synced-"], [data-testid="empty-report"]')].map(
        (e) => e.innerText,
      );
    });
    // The talents page has its own empty state, with no button once something has arrived.
    if (!path.endsWith("/talents")) expect(states.length).toBeGreaterThan(0);
    for (const text of states) {
      expect(text).not.toMatch(/\$ |battlehoned [a-z]|(^|\s)--[a-z]|\bscope|gear_talents|lab-addon/);
      expect(text).not.toMatch(/\bno (gear|talents|spells|keys|macros|characters?)\b/i);
    }
  });
}
