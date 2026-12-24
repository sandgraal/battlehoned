import { expect, test, type Page } from "@playwright/test";

// The character page (M26-12) on the built app, rendering from report rows
// in M26-11's shape: its fixtures in web/fixtures/reports/ and this page's
// own in web/fixtures/character/ (real CLI output on the captured install,
// and two constructed characters: hostile text and a damaged body). Wowhead's icon host is answered locally: no test reaches a live
// service (ADR-0012).

const FULL = "/c/sandgraal-rizzen";
const FIRST_SYNC = "/c/sandgraal-rizzen-first-sync";
const M2611 = "/c/sandgraal-rizzen-13";
const HOSTILE = "/c/constructed-hostile-text";
const DAMAGED = "/c/constructed-damaged";

// A 1 x 1 PNG, constructed: the stand-in for every icon.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

async function stubIcons(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.route("https://wow.zamimg.com/**", async (route) => {
    asked.push(route.request().url());
    await route.fulfill({ status: 200, contentType: "image/png", body: PIXEL });
  });
  return asked;
}

function watch(page: Page) {
  const problems: string[] = [];
  page.on("console", (msg) => {
    if (/Content Security Policy|Content-Security-Policy/i.test(msg.text())) problems.push(msg.text());
  });
  page.on("pageerror", (err) => problems.push(err.message));
  return problems;
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test("the character page draws every panel from its synced report", async ({ page }) => {
  const asked = await stubIcons(page);
  const problems = watch(page);
  const res = await page.goto(FULL);
  expect(res?.status()).toBe(200);
  expect(res?.headers()["content-security-policy"]).toContain("img-src 'self' data: blob: https://wow.zamimg.com");
  expect(res?.headers()["x-robots-tag"]).toContain("noindex");
  await page.waitForLoadState("networkidle");

  // The banner, and the page says it is private and a demo.
  await expect(page.getByTestId("char-name")).toHaveText("Sandgraal Rizzen");
  await expect(page.getByTestId("char-banner")).toContainText("Level 30 · Undead Warlock");
  await expect(page.getByTestId("char-banner")).toContainText("Booty Bay Cartel");
  await expect(page.getByTestId("char-ilvl")).toHaveText("28.1");
  await expect(page.getByTestId("private-note")).toContainText("Only you see this page");
  await expect(page.getByTestId("demo-banner")).toBeVisible();

  // Every panel says when its report was synced; none says it is missing.
  await page.getByTestId("more-today").locator("summary").first().click();
  await page.getByTestId("more-spells").locator("summary").first().click();
  await page.getByTestId("plan-twink").click();
  for (const kind of ["char-gear", "char-twink", "char-spells"]) {
    await expect(page.getByTestId(`panel-${kind}`).first()).toBeVisible();
    await expect(page.getByTestId(`synced-${kind}`).first()).toContainText("Last changed");
    await expect(page.getByTestId(`not-synced-${kind}`)).toHaveCount(0);
  }

  // The paperdoll: Wowhead links, icons, quality colours, an empty slot, a gap.
  const shirt = page.getByTestId("slot-4");
  await expect(shirt).toContainText("Brown Linen Shirt");
  await expect(shirt.locator("a.doll-item")).toHaveAttribute("href", "https://www.wowhead.com/forever/item=4344");
  await expect(shirt.locator("a.doll-item")).toHaveClass(/q-common/);
  await expect(shirt.locator("img")).toHaveAttribute(
    "src",
    "https://wow.zamimg.com/images/wow/icons/large/inv_shirt_02.jpg",
  );
  await expect(page.getByTestId("slot-6").locator("a.doll-item")).toHaveClass(/q-rare/);
  await expect(page.getByTestId("slot-17")).toContainText("Empty");
  // An empty off hand behind a two-handed staff is not a gain.
  await expect(page.getByTestId("gap-17")).toHaveCount(0);
  await expect(page.getByTestId("gap-7")).toHaveText("+7.8");
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.every((u) => u.startsWith("https://wow.zamimg.com/images/wow/icons/large/"))).toBe(true);

  // Twink gaps in place: a slot shows its suggestions; Today is behind its summary.
  await expect(page.getByTestId("twink")).toContainText("12 slots");
  await page.getByTestId("gap-7").click();
  await expect(page.getByTestId("slot-suggestions")).toContainText("Legs: suggestions");
  await expect(page.getByTestId("pick-7")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("slot-suggestions")).toHaveCount(0);
  await expect(page.getByTestId("pick-7")).toBeFocused();
  await expect(page.getByTestId("note")).toContainText("Level 30 now");
  await expect(page.getByTestId("bags")).toContainText("Bags nearly full: 1 of 20 slots free in general bags");
  await expect(page.getByTestId("char-links").getByRole("link", { name: /Armory/ })).toHaveAttribute(
    "href",
    /^https:\/\/worldofwarcraft\.blizzard\.com\//,
  );

  expect(problems).toEqual([]);
  await expectNoHorizontalScroll(page);
});

test("talents, the timeline and SimulationCraft have pages of their own", async ({ page }) => {
  await stubIcons(page);
  const problems = watch(page);
  await page.goto(FULL);
  await page.getByTestId("talents-link").click();
  await expect(page).toHaveURL(/\/talents$/);
  await expect(page.getByTestId("synced-talents-char")).toContainText("Last changed");
  await expect(page.getByTestId("loadout")).toHaveText("CIdBa0K/6fjlwoPQnhZ43PxtUAAAAAAgZmLwcBMzFcB");
  await expectNoHorizontalScroll(page);
  await page.goto(FULL);
  await page.getByTestId("timeline-link").click();
  await expect(page.getByTestId("synced-char-history")).toContainText("Last changed");
  await expect(page.getByTestId("timeline-entry")).toHaveCount(2);
  await expectNoHorizontalScroll(page);
  await page.goto(FULL);
  await page.getByTestId("simc-link").click();
  await expect(page.getByTestId("synced-char-simc")).toContainText("Last changed");
  await expect(page.getByTestId("simc-text")).toContainText('warlock="Sandgraal"');
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test("another bracket is the site's own list, and the plan can be left", async ({ page }) => {
  await stubIcons(page);
  await page.goto(`${FULL}#twink`);
  await expect(page.getByTestId("bracket-choice")).toBeVisible();
  // Every bracket the report lists is in the site's own lists now (M26-31): none is a command.
  for (const b of ["29", "49", "59"]) {
    await page.getByTestId("bracket-choice").getByLabel(b).check();
    await expect(page.getByTestId("bracket-from-table")).toBeVisible();
    await expect(page.getByTestId("bracket-command")).toHaveCount(0);
  }
  await page.getByTestId("plan-twink").click();
  await expect(page.getByTestId("bracket-choice")).toBeHidden();
  await expect(page.locator(".gap-chip:visible")).toHaveCount(0);
});

test("spells filter by key and no key", async ({ page }) => {
  await stubIcons(page);
  await page.goto(FULL);
  await page.getByTestId("more-spells").locator("summary").first().click();
  await expect(page.getByTestId("spell-advice")).toContainText("Spells with no key");
  await expect(page.getByTestId("killed-by")).toContainText("of 15 deaths");
  await page.getByTestId("spellbook").locator("summary").click();
  const spells = page.getByTestId("spells").getByTestId("spell");
  await expect(spells).toHaveCount(64);
  await page.getByTestId("spells-filter-no-key").click();
  await expect(page.getByTestId("spells-filter-no-key")).toHaveAttribute("aria-pressed", "true");
  await expect(spells).toHaveCount(19);
  // A key of its own (15 spells) or a key on a macro that casts it (11 more).
  await page.getByTestId("spells-filter-key").click();
  await expect(spells).toHaveCount(26);
  await page.getByTestId("spells-filter-all").click();
  await expect(spells).toHaveCount(64);
});

test("the SimulationCraft text copies", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await stubIcons(page);
  await page.goto(`${FULL}/simc`);
  await expect(page.getByTestId("simc-text")).toContainText('warlock="Sandgraal"');
  await page.getByTestId("simc-copy").click();
  await expect(page.getByTestId("simc-copy")).toHaveText("Copied");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("# SimulationCraft profile for simc-forever");
});

test("panels whose report is not synced say so", async ({ page }) => {
  await stubIcons(page);
  await page.goto(FIRST_SYNC);
  await expect(page.getByTestId("char-name")).toHaveText("Sandgraal Rizzen");
  await expect(page.getByTestId("synced-char-gear").first()).toContainText("Last changed");
  for (const kind of ["char-twink", "char-spells"]) {
    // The first is the page's own panel; the timeline's look back says it again, folded.
    await expect(page.getByTestId(`not-synced-${kind}`).first()).toContainText("Not synced yet");
    await expect(page.getByTestId(`not-synced-${kind}`).first()).toContainText("the reports scope");
    await expect(page.getByTestId(`not-synced-${kind}`).first()).toContainText("asks for a yes");
    await expect(page.getByTestId(`synced-${kind}`)).toHaveCount(0);
  }
  for (const [path, kind] of [["simc", "char-simc"], ["timeline", "char-history"]] as const) {
    await page.goto(`${FIRST_SYNC}/${path}`);
    await expect(page.getByTestId(`not-synced-${kind}`).first()).toContainText("Not synced yet");
    await expect(page.getByTestId(`not-synced-${kind}`).first()).toContainText("the reports scope");
    await expect(page.getByTestId(`not-synced-${kind}`).first()).toContainText("asks for a yes");
    await expect(page.getByTestId(`synced-${kind}`)).toHaveCount(0);
  }
  await page.goto(`${FIRST_SYNC}/talents`);
  await expect(page.getByTestId("empty-report").first()).toContainText("Your talent tree shows here once");
  await page.goto(FIRST_SYNC);
  // Without the twink report the paperdoll claims no gap.
  await expect(page.locator(".gap-chip")).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test("the codex is a printable book of the character", async ({ page }) => {
  await stubIcons(page);
  const problems = watch(page);
  // The old address is the timeline's look back, opened (M28-12).
  await page.goto(`${FULL}/codex`);
  await expect(page).toHaveURL(/\/c\/sandgraal-rizzen\/timeline#look-back$/);
  const codex = page.getByTestId("codex");
  await expect(codex.getByRole("heading", { level: 2 })).toHaveText("Sandgraal Rizzen");
  for (const part of ["Gear", "Professions", "Talents", "Journal"]) {
    await expect(codex.getByRole("heading", { level: 3, name: part })).toBeVisible();
  }
  await expect(codex).toContainText("Staff of Soran'ruk");
  await expect(page.getByTestId("print")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".site-header")).toBeHidden();
  await expect(page.getByTestId("print")).toBeHidden();
  await expect(page.getByTestId("time-machine")).toBeHidden();
  await expect(codex.getByRole("heading", { level: 2 })).toBeVisible();
  expect(problems).toEqual([]);
  await page.emulateMedia({ media: "screen" });
  await expectNoHorizontalScroll(page);
});

test("the codex of a first sync says which parts are not synced", async ({ page }) => {
  await stubIcons(page);
  await page.goto(`${FIRST_SYNC}/codex`);
  await expect(page.getByTestId("codex")).toContainText("Staff of Soran'ruk");
  await expect(page.getByTestId("codex").getByTestId("not-synced-talents-char")).toBeVisible();
  await expect(page.getByTestId("codex").getByTestId("not-synced-char-history")).toBeVisible();
});

test("an unknown character is a 404", async ({ page }) => {
  const res = await page.goto("/c/no-such-character");
  expect(res?.status()).toBe(404);
  const bad = await page.goto("/c/no-such-character/codex");
  expect(bad?.status()).toBe(404);
});

test("M26-11's report rows draw, every panel synced", async ({ page }) => {
  await stubIcons(page);
  const problems = watch(page);
  const res = await page.goto(M2611);
  expect(res?.status()).toBe(200);
  await expect(page.getByTestId("char-banner")).toContainText("Level 13");
  for (const kind of ["char-gear", "char-twink", "char-spells"]) {
    await expect(page.getByTestId(`synced-${kind}`).first()).toContainText("Last changed");
  }
  await expect(page.getByTestId("twink")).toContainText("19");
  await expect(page.getByTestId("bags")).toContainText("Syndicator");
  await page.goto(`${M2611}/simc`);
  await expect(page.getByTestId("simc-left-out")).toContainText("Left out: name: the record holds none");
  for (const [path, kind] of [["talents", "talents-char"], ["timeline", "char-history"]] as const) {
    await page.goto(`${M2611}/${path}`);
    await expect(page.getByTestId(`synced-${kind}`)).toContainText("Last changed");
  }
  expect(problems).toEqual([]);
});

test("control and format characters are shown as codes, and never copied", async ({ page }) => {
  await stubIcons(page);
  await page.goto(HOSTILE);
  const code = "a⟨U+202E⟩b⟨U+0007⟩⟨U+000D⟩⟨U+000A⟩c d";
  await expect(page.getByTestId("slot-1")).toContainText(`Hat ${code}`);
  await expect(page.getByTestId("note")).toContainText(`Note ${code}`);
  await expect(page.getByTestId("char-links")).toContainText(`Armory ${code}`);

  // Nothing on the page applies the override: no raw U+202E in its text.
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/[\u202e\u0007]/);
  // Copy is refused, and says why.
  await page.goto(`${HOSTILE}/simc`);
  await expect(page.getByTestId("simc-text")).toContainText("# a⟨U+202E⟩b⟨U+0007⟩⟨U+000D⟩");
  expect(await page.locator("main").innerText()).not.toMatch(/[\u202e\u0007]/);
  await expect(page.getByTestId("simc-copy")).toBeDisabled();
  await expect(page.getByTestId("simc-copy-refused")).toContainText("U+202E");
  await page.goto(`${HOSTILE}/talents`);
  await expect(page.getByTestId("loadout")).toHaveText("CIdBa0K⟨U+202E⟩/6fj");
  await expect(page.getByTestId("loadout-copy")).toBeDisabled();
  await expect(page.getByTestId("loadout-copy-refused")).toContainText("U+202E");
});

test("a damaged report says it could not be read, and the page still renders", async ({ page }) => {
  await stubIcons(page);
  const problems = watch(page);
  const res = await page.goto(DAMAGED);
  expect(res?.status()).toBe(200);
  await expect(page.getByTestId("not-synced-char-gear").first()).toContainText("This report could not be read");
  await page.goto(`${DAMAGED}/simc`);
  await expect(page.getByTestId("synced-char-simc")).toContainText("Last changed");
  const codex = await page.goto(`${DAMAGED}/codex`);
  expect(codex?.status()).toBe(200);
  await expect(page.getByTestId("codex").getByTestId("not-synced-char-gear").first()).toContainText(
    "This report could not be read",
  );
  expect(problems).toEqual([]);
});

test("a same-item upgrade shows in the Timeline and the codex; a gear report with no today renders", async ({
  page,
}) => {
  await stubIcons(page);
  const problems = watch(page);
  const res = await page.goto("/c/constructed-edge-cases");
  expect(res?.status()).toBe(200);
  await expect(page.getByTestId("char-name")).toHaveText("Sandgraal Rizzen");
  await expect(page.getByTestId("synced-char-gear").first()).toContainText("Last changed");
  await page.goto("/c/constructed-edge-cases/timeline");
  await expect(page.getByTestId("timeline-entry").first()).toContainText(
    "Feet: Spidersilk Boots, item level 25 → 30",
  );
  const codex = await page.goto("/c/constructed-edge-cases/codex");
  expect(codex?.status()).toBe(200);
  await expect(page.getByTestId("codex")).toContainText("Feet: Spidersilk Boots, item level 25 → 30");
  expect(problems).toEqual([]);
});

test("the Profiles row and the Tools row are on separate lines", async ({ page }) => {
  await stubIcons(page);
  for (const width of [360, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FULL);
    const links = page.getByTestId("char-links");
    const profiles = await links.getByRole("group", { name: "Profiles" }).boundingBox();
    const tools = await links.getByRole("group", { name: "Tools" }).boundingBox();
    if (!profiles || !tools) throw new Error(`no box at ${width}px`);
    expect(tools.y, `${width}px`).toBeGreaterThanOrEqual(profiles.y + profiles.height);
  }
});
