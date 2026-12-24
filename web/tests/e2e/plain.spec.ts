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
