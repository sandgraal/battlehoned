import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { POSIX_KEPT } from "./shell";

// The Keybinds page (M26-13) on the built app, from report rows in M26-11's
// shape: M26-11's own binds and macros rows (real CLI output) for
// sandgraal-rizzen, and web/fixtures/keybinds/ for the constructed layout
// with a finding in every coach section and for hostile text. No test
// reaches a live service (ADR-0012); the site writes nothing anywhere: an
// edit becomes a proposal file the test downloads and reads.

test.use({ storageState: POSIX_KEPT });

const REAL = "/c/sandgraal-rizzen/keybinds";
const BUILT = "/c/constructed-keybinds/keybinds";
const HOSTILE = "/c/constructed-hostile-text/keybinds";
const SHOTS = process.env.WEB_SHOTS_DIR;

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

async function shot(page: Page, name: string, project: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/m26-13-${name}-${project}.png`, fullPage: true });
}

test("the real reports draw every panel", async ({ page }, info) => {
  const problems = watch(page);
  await page.route("https://wow.zamimg.com/**", (route) => route.abort());
  const res = await page.goto(REAL);
  expect(res?.status()).toBe(200);
  expect(res?.headers()["x-robots-tag"]).toContain("noindex");
  await expect(page.getByTestId("keybinds-title")).toHaveText("Keybinds: Sandgraal Rizzen");
  for (const kind of ["binds-list", "binds-coach", "macros-list", "macros-check"]) {
    await expect(page.getByTestId(`synced-${kind}`).first()).toContainText("Last sent");
    await expect(page.getByTestId(`not-synced-${kind}`)).toHaveCount(0);
  }
  // binds list's Q, named by what the spellbook record puts on it, and the
  // spell on 1 (a default key the file leaves out).
  await expect(page.getByTestId("key-Q")).toContainText("Curse of Exhaustion");
  await expect(page.getByTestId("key-1")).toContainText("Corruption");
  await expect(page.getByTestId("key-BUTTON3")).toContainText("Drain Life");
  await expect(page.getByTestId("key-NUMPADPLUS")).toHaveClass(/kind-cleared/);
  await page.getByTestId("layer-alt").click();
  await expect(page.getByTestId("key-ALT-I")).toContainText("Itemtree: open");
  await expect(page.getByTestId("key-ALT-I")).toHaveAttribute("title", /\[ITEMTREE_OPEN\]$/);
  // The coach: no finding, its warning, and what it withheld.
  await expect(page.getByTestId("coach-count")).toHaveText("0 findings");
  // The advice shown rests on no cast, so the log's owner is said only in the coach's own list.
  await expect(page.getByTestId("advice-warning")).toHaveCount(0);
  await expect(page.getByTestId("coach-warning")).toHaveText(
    "The combat log used here has no casts by Sandgraal, so what it says you cast may be about Labchard.",
  );
  await expect(page.getByTestId("changes-how")).not.toHaveAttribute("open");
  await expect(page.getByTestId("coach-cannot-judge")).toContainText("bound-never-cast");
  // 29 character macros; the check's 33 findings; at least 26 on no bar. They
  // name spells a warlock's spellbook does not list, so none is called broken
  // and the list shows the first few.
  await expect(page.getByTestId("macro")).toHaveCount(3);
  await page.getByTestId("macros-all").click();
  await expect(page.getByTestId("macro")).toHaveCount(29);
  await expect(page.getByTestId("macro-check-count")).toHaveText("33 findings");
  await expect(page.getByTestId("no-bar-at-least")).toHaveText("26");
  await expect(page.getByTestId("changes-none")).toBeVisible();
  await expect(page.getByTestId("macro-verdict").first()).toHaveText("cannot be checked");
  // The game's defaults, which the file leaves out, from the addon's record.
  await page.getByTestId("layer-none").click();
  await expect(page.getByTestId("key-W")).toContainText("Move Forward");
  await expect(page.getByTestId("key-W")).toHaveAttribute("aria-label", "W: Move Forward, in game, not in the saved file");
  await page.getByTestId("key-W").click();
  await expect(page.getByTestId("key-story")).toHaveText("Not in the saved file; the game held it when you last played.");
  await page.getByTestId("unbind").click();
  await expect(page.getByTestId("unbind-default")).toHaveText("After you unbind W, the game may put its default back.");
  await page.getByTestId("key-NUMPADPLUS").click();
  await expect(page.getByTestId("key-NUMPADPLUS")).toContainText("off");
  await expect(page.getByTestId("key-holds")).toHaveText("Turned off: this key does nothing in the game, so it is free to use");
  // Only a difference is marked on a key; the legend says what the signs mean.
  await expect(page.getByTestId("key-W").locator(".kb-mark")).toHaveCount(0);
  await expect(page.getByTestId("keymap").getByRole("list", { name: "Colours" })).toContainText("differs from the game when you last played");
  await page.getByTestId("layer-alt").click();
  await expect(page.getByTestId("key-ALT-I").locator(".kb-mark")).toHaveText("≠");
  await expect(page.getByTestId("key-ALT-I")).toHaveAttribute("aria-label", /, differs$/);
  expect(problems).toEqual([]);
  await expectNoHorizontalScroll(page);
  await shot(page, "real", info.project.name);
});

test("the character page links to Keybinds", async ({ page }) => {
  await page.route("https://wow.zamimg.com/**", (route) => route.abort());
  await page.goto("/c/sandgraal-rizzen");
  await page.getByTestId("keybinds-link").click();
  await expect(page).toHaveURL(/\/c\/sandgraal-rizzen\/keybinds$/);
  await expect(page.getByTestId("keybinds-title")).toBeVisible();
});

test("modifier layers, mouse buttons and each key's action", async ({ page }) => {
  await page.goto(BUILT);
  await expect(page.getByTestId("key-1")).toContainText("Shadow Bolt");
  await expect(page.getByTestId("key-1")).toHaveClass(/kind-spell/);
  await expect(page.getByTestId("key-W")).toContainText("Move Forward");
  await expect(page.getByTestId("key-BUTTON4")).toContainText("Fear");
  await expect(page.getByTestId("key-BUTTON4")).toHaveClass(/kind-spell/);
  await expect(page.getByTestId("key-BUTTON5")).toHaveClass(/kind-item/);
  await expect(page.getByTestId("key-G")).toHaveClass(/kind-free/);
  await page.getByTestId("layer-shift").click();
  await expect(page.getByTestId("layer-shift")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("key-SHIFT-W")).toContainText("Action Bar 3 (bottom right) button 2");
  await page.getByTestId("layer-alt").click();
  await expect(page.getByTestId("key-ALT-Z")).toHaveClass(/kind-macro/);
  await expect(page.getByTestId("key-ALT-6")).toContainText("Searing Pain");
  // A chord of two modifiers is listed under the drawing.
  await expect(page.getByTestId("other-keys")).toContainText("CTRL-SHIFT-F");
  await page.getByTestId("key-ALT-6").click();
  await expect(page.getByTestId("key-holds")).toContainText("Searing Pain");
});

test("the coach's findings, each fix added to the changes", async ({ page }, info) => {
  await page.goto(BUILT);
  await page.getByTestId("coach").locator("summary").first().click();
  await expect(page.getByTestId("coach-count")).toHaveText("7 findings");
  for (const s of ["duplicate-keys", "movement-conflicts", "modifier-overload", "bound-never-cast"]) {
    await expect(page.getByTestId(`coach-${s}`).getByTestId("coach-item")).toHaveCount(1);
  }
  await expect(page.getByTestId("coach-bound-never-cast")).toContainText("Life Tap");
  await expect(page.getByTestId("coach-modifier-overload")).toContainText("No fix:");
  await page.getByTestId("coach-duplicate-keys").getByTestId("add-fix").click();
  await expect(page.getByTestId("coach-duplicate-keys").getByTestId("add-fix")).toHaveText("Added");
  await page.getByTestId("coach-movement-conflicts").getByTestId("add-fix").click();
  await expect(page.getByTestId("change")).toHaveCount(3);
  await expect(page.getByTestId("change-list")).toContainText("Unbind F");
  await expect(page.getByTestId("change-list")).toContainText("Bind V to Action Bar 3 (bottom right) button 2");
  await expect(page.getByTestId("key-V")).toHaveClass(/changed/);
  await expect(page.getByTestId("command-apply")).toHaveText("battlehoned binds coach --apply Sandgraal-Rizzen-keybinds.toml --character 1/Sandgraal-Rizzen");
  await shot(page, "coach", info.project.name);
});

test("bind, unbind and swap build a proposal file to download", async ({ page }, info) => {
  const problems = watch(page);
  await page.goto(BUILT);
  // Swap Q and E.
  await page.getByTestId("key-Q").click();
  await page.getByTestId("swap").click();
  await expect(page.getByTestId("swap-say")).toContainText("Pick the key to swap with Q");
  await page.getByTestId("key-E").click();
  await expect(page.getByTestId("key-Q")).toContainText("Action Bar 2 (bottom left) button 3");
  // Unbind B, bind G.
  await page.getByTestId("key-B").click();
  await page.getByTestId("unbind").click();
  await page.getByTestId("key-G").click();
  await page.getByTestId("bind-select").selectOption("ACTIONBUTTON7");
  await page.getByTestId("bind").click();
  await expect(page.getByTestId("change")).toHaveCount(4);
  await expect(page.getByTestId("changes-float")).toContainText("4 changes");

  // The site applies nothing. Apply on my PC queues a plan, and only for a
  // signed-in player (M26-16); signed out, the file and the commands remain.
  await expect(page.getByTestId("apply-on-pc")).toHaveCount(0);
  expect(await page.locator("main").innerText()).not.toMatch(/\bM\d+-\d+\b/);
  await expect(page.getByTestId("command-check")).toHaveText("battlehoned char proposal --file Sandgraal-Rizzen-keybinds.toml --character 1/Sandgraal-Rizzen");

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("proposal-download").click()]);
  expect(download.suggestedFilename()).toBe("Sandgraal-Rizzen-keybinds.toml");
  const path = await download.path();
  const text = readFileSync(path, "utf8");
  expect(text).toContain('character = "Sandgraal-Rizzen"');
  expect(text).toContain('[[change]]\nop = "bind"\nkey = "Q"\ncommand = "MULTIACTIONBAR1BUTTON3"');
  expect(text).toContain('[[change]]\nop = "bind"\nkey = "E"\ncommand = "MULTIACTIONBAR1BUTTON1"');
  expect(text).toContain('[[change]]\nop = "unbind"\nkey = "B"');
  expect(text).toContain('[[change]]\nop = "bind"\nkey = "G"\ncommand = "ACTIONBUTTON7"');
  expect(problems).toEqual([]);
  await expectNoHorizontalScroll(page);
  await shot(page, "changes", info.project.name);
});

test("macro edits, a new macro and a removal from the no-bar list", async ({ page }, info) => {
  await page.goto(BUILT);
  // The ones that need a look first (one that only cannot be checked is not
  // among them); the rest on request.
  await expect(page.getByTestId("macro")).toHaveCount(4);
  await page.getByTestId("macros-all").click();
  await expect(page.getByTestId("macro")).toHaveCount(7);
  const wave = page.getByTestId("macro").filter({ hasText: "Wave" });
  await expect(wave).toContainText("shared by every character; only this one's bars were checked");
  await expect(wave.getByTestId("macro-remove")).toHaveCount(0);
  const fear = page.getByTestId("macro").filter({ hasText: "Fear" }).first();
  await fear.getByTestId("macro-edit").click();
  await fear.getByTestId("macro-textarea").fill("#showtooltip Fear\n/cast Fear");
  await expect(fear.getByTestId("macro-length")).toContainText("28 of 255 characters");
  await fear.getByTestId("macro-save").click();
  await expect(fear.getByTestId("macro-body")).toHaveText("#showtooltip Fear\n/cast Fear");
  await expect(page.getByTestId("macro").filter({ hasText: "Portal" }).getByTestId("macro-length")).toHaveClass(/warn/);

  await page.getByTestId("macro").filter({ hasText: "Dance" }).getByTestId("macro-remove").click();

  await page.getByTestId("macro-add-form").locator("summary").click();
  await page.getByTestId("macro-add-name").fill("Bolt");
  await page.getByTestId("macro-add-body").fill("/cast Shadow Bolt");
  await page.getByTestId("macro-add").click();
  await expect(page.getByTestId("macro-new")).toHaveCount(1);

  await expect(page.getByTestId("change")).toHaveCount(3);
  // Macros alone are macros fix's.
  await expect(page.getByTestId("command-apply")).toHaveText("battlehoned macros fix --apply Sandgraal-Rizzen-keybinds.toml --character 1/Sandgraal-Rizzen");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("proposal-download").click()]);
  const text = readFileSync(await download.path(), "utf8");
  expect(text).toContain('op = "macro set"\nscope = "character"\nid = "0100000000000001"\nbody = "#showtooltip Fear\\n/cast Fear"');
  expect(text).toContain('op = "macro remove"\nscope = "character"\nid = "0100000000000003"');
  expect(text).toContain('op = "macro add"\nscope = "character"\nname = "Bolt"\nbody = "/cast Shadow Bolt"');
  await expect(page.getByTestId("macro-check-count")).toHaveText("6 findings");
  await expectNoHorizontalScroll(page);
  await shot(page, "macros", info.project.name);
});

test("what to fix first, and each macro's fix and assistant copy", async ({ page }, info) => {
  await page.goto(BUILT);
  const first = page.getByTestId("advice-item").first();
  await expect(first).toContainText("Drain Life has no key");
  await first.getByTestId("advice-fix").click();
  await expect(page.getByTestId("change")).toHaveCount(1);
  const pet = page.getByTestId("macro").filter({ hasText: "Pet attack" });
  await expect(pet.getByTestId("macro-verdict")).toHaveText("could be better");
  await expect(pet.getByTestId("macro-ask")).toBeEnabled();
  await pet.getByTestId("macro-suggestion").click();
  await expect(pet.getByTestId("macro-body")).toHaveText("#showtooltip\n/petattack");
  await expect(page.getByTestId("change")).toHaveCount(2);
  await expectNoHorizontalScroll(page);
  await shot(page, "advice", info.project.name);
});

test("an over-long macro is refused before the file is offered", async ({ page }) => {
  await page.goto(BUILT);
  await page.getByTestId("macros-all").click();
  const dance = page.getByTestId("macro").filter({ hasText: "Dance" }).first();
  await dance.getByTestId("macro-edit").click();
  await dance.getByTestId("macro-textarea").fill("/dance\n" + "x".repeat(260));
  await dance.getByTestId("macro-save").click();
  await expect(page.getByTestId("changes-problems")).toContainText("over the game's 255");
  await expect(page.getByTestId("proposal-download")).toHaveCount(0);
});

test("the cheat sheet prints the keys by modifier", async ({ page }, info) => {
  const problems = watch(page);
  await page.goto(BUILT);
  await page.getByTestId("sheet-link").click();
  await expect(page).toHaveURL(/\/c\/constructed-keybinds\/keybinds\/sheet$/);
  const sheet = page.getByTestId("cheat-sheet");
  await expect(sheet.getByRole("heading", { level: 1 })).toHaveText("Keys of Sandgraal Rizzen");
  const captions = await sheet.locator("caption").allInnerTexts();
  expect(captions).toEqual(["No modifier", "Shift", "Ctrl", "Alt", "More than one modifier"]);
  await expect(sheet).toContainText("Shadow Bolt");
  await expect(sheet).not.toContainText("Turned off");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".site-header")).toBeHidden();
  await expect(page.getByTestId("print")).toBeHidden();
  await shot(page, "sheet", info.project.name);
  await page.emulateMedia({ media: "screen" });
  expect(problems).toEqual([]);
  await expectNoHorizontalScroll(page);
});

test("hostile text in key names and macros is shown as codes, never copied or edited", async ({ page }, info) => {
  await page.goto(HOSTILE);
  const code = "a⟨U+202E⟩b⟨U+0007⟩⟨U+000D⟩⟨U+000A⟩c d";
  await expect(page.getByTestId("key-E")).toContainText(code);
  await expect(page.getByTestId("other-keys")).toContainText(`K${code}`);
  await expect(page.getByTestId("other-keys")).toContainText("SHIFT-⟨U+202E⟩");
  const bad = page.getByTestId("macro").filter({ hasText: "Name a⟨U+202E⟩" });
  await expect(bad.getByTestId("macro-name")).toHaveText(`Name ${code}`);
  await expect(bad.getByTestId("macro-body")).toContainText(`/cast ${code}`);
  await expect(bad.getByTestId("macro-copy")).toBeDisabled();
  await expect(bad.getByTestId("macro-copy-refused")).toContainText("U+202E");
  await expect(bad.getByTestId("macro-edit")).toHaveCount(0);
  await expect(bad.getByTestId("macro-not-editable")).toBeVisible();
  // A plain macro still copies and edits.
  const plain = page.getByTestId("macro").filter({ hasText: "Plain" });
  await expect(plain.getByTestId("macro-copy")).toBeEnabled();
  await expect(plain.getByTestId("macro-edit")).toBeVisible();
  // A key whose name holds a code is drawn but cannot be changed.
  await page.getByTestId(`other-K${code}`).click();
  await expect(page.getByTestId("key-not-editable")).toBeVisible();
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/[\u202e\u0007]/);
  // The reports this character lacks say so.
  await expect(page.getByTestId("not-synced-binds-coach")).toBeVisible();
  await expect(page.getByTestId("not-synced-macros-check").first()).toBeVisible();
  await shot(page, "hostile", info.project.name);
});

test("a character with no keybinds reports says each is not synced", async ({ page }) => {
  const res = await page.goto("/c/sandgraal-rizzen-first-sync/keybinds");
  expect(res?.status()).toBe(200);
  for (const kind of ["binds-list", "binds-coach", "macros-list"]) {
    await expect(page.getByTestId(`not-synced-${kind}`).first()).toContainText("Your computer has not sent");
  }
  const missing = await page.goto("/c/no-such-character/keybinds");
  expect(missing?.status()).toBe(404);
  const sheet = await page.goto("/c/no-such-character/keybinds/sheet");
  expect(sheet?.status()).toBe(404);
});

test("a main bar key the saved file leaves out can be swapped and unbound", async ({ page }) => {
  await page.route("https://wow.zamimg.com/**", (route) => route.abort());
  await page.goto(REAL);
  // Q holds Action Bar 2 button 1; 1 holds Corruption, at the game's default.
  await page.getByTestId("key-Q").click();
  await page.getByTestId("swap").click();
  await page.getByTestId("key-1").click();
  await expect(page.getByTestId("keymap-said")).toContainText("Swapped Q and 1");
  await expect(page.getByTestId("change")).toHaveCount(2);
  await expect(page.getByTestId("key-unknown")).toHaveCount(0);
  await expect(page.getByTestId("unbind")).toBeEnabled();
  const bind = page.getByTestId("bind-select");
  await expect(bind).toContainText("Action Bar button 12");
  await expect(bind.locator("optgroup").first()).toHaveAttribute("label", "Action bars");
  // Typed, by keyboard: only the matches stay, and one can be chosen.
  await page.getByTestId("bind-find").fill("move forward");
  await expect(bind.locator("option")).toHaveText(["1 command found…", "Move Forward"]);
  await bind.selectOption("MOVEFORWARD");
  await page.getByTestId("bind").click();
  // It replaces the change already made to this key.
  await expect(page.getByTestId("change")).toHaveCount(2);
  await expect(page.getByTestId("change-list")).toContainText("Bind 1 to Move Forward");
});

/**
 * Waits until the page's script runs: a click before that does nothing, and a
 * key held before that is never heard.
 */
async function hydrated(page: Page) {
  await expect(async () => {
    await page.getByTestId("layer-ctrl").click();
    await expect(page.getByTestId("layer-ctrl")).toHaveAttribute("aria-pressed", "true", { timeout: 500 });
  }).toPass();
  await page.getByTestId("layer-none").click();
  await expect(page.getByTestId("layer-none")).toHaveAttribute("aria-pressed", "true");
}

test("holding Shift, Ctrl or Alt shows that layer; letting go restores the chosen one", async ({ page }) => {
  await page.goto(REAL);
  const pressed = (id: string) => expect(page.getByTestId(`layer-${id}`)).toHaveAttribute("aria-pressed", "true");
  await hydrated(page);
  for (const [key, id] of [["Shift", "shift"], ["Control", "ctrl"], ["Alt", "alt"]] as const) {
    await page.keyboard.down(key);
    await pressed(id);
    await page.keyboard.up(key);
    await pressed("none");
  }
  await page.getByTestId("layer-ctrl").click();
  await page.keyboard.down("Alt");
  await pressed("alt");
  await expect(page.getByTestId("key-ALT-I")).toBeVisible();
  await page.keyboard.up("Alt");
  await pressed("ctrl");

  // Two modifiers, and a modifier used in a shortcut, leave the chosen layer.
  await page.keyboard.down("Shift");
  await page.keyboard.down("Alt");
  await pressed("ctrl");
  await page.keyboard.up("Alt");
  await pressed("shift");
  await page.keyboard.press("a");
  await pressed("ctrl");
  await page.keyboard.up("Shift");

  // The release is never heard after the window loses focus.
  await page.keyboard.down("Shift");
  await pressed("shift");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await pressed("ctrl");
  await page.keyboard.up("Shift");
});

test("typing in a field leaves the layer alone", async ({ page }) => {
  await page.goto(REAL);
  await hydrated(page);
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.id = "typing-probe";
    document.querySelector("main")?.prepend(input);
  });
  await page.locator("#typing-probe").focus();
  await page.keyboard.down("Shift");
  await expect(page.getByTestId("layer-none")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("A");
  await page.keyboard.up("Shift");
  await expect(page.locator("#typing-probe")).toHaveValue("A");
});

test("Keybinds & macros is in the top row, also on the cheat sheet", async ({ page }) => {
  const top = page.getByRole("navigation", { name: "Site" });
  await page.goto("/c/sandgraal-rizzen");
  await top.getByRole("link", { name: "Keybinds & macros" }).click();
  await expect(page).toHaveURL(/\/c\/sandgraal-rizzen\/keybinds$/);
  await expect(top.locator('[aria-current="page"]')).toHaveText("Keybinds & macros");
  await page.goto("/c/sandgraal-rizzen/keybinds/sheet");
  await expect(top.locator('[aria-current="page"]')).toHaveText("Keybinds & macros");
});
