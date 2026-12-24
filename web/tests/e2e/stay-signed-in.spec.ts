import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { AuthStandIn } from "../authstandin";
import { startStandIn, type StandIn } from "./standin";

// M31-18 on the built app: a sign-in lasts 30 days. Two servers that share no
// memory, one stand-in for Supabase Auth that rotates refresh tokens as the
// real one documents; every token and row is constructed.

const DAY = 86_400_000;
const auth = new AuthStandIn();
let one: StandIn;
let two: StandIn;

const characters = [
  { id: "00000001-0000-4000-8000-000000000000", name: "Aaron", realm: "Testrealm", region: "us", class_name: "WARLOCK", level: 9, snapshot_at: "2026-12-01T10:00:00Z" },
];

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  const tables = (table: string) => (table === "characters" ? characters : []);
  one = await startStandIn(tables, auth);
  two = await startStandIn(tables, auth, one);
});
test.afterAll(async () => {
  await two.close();
  await one.close();
});
test.beforeEach(async ({ page }) => {
  auth.mode = "up";
  auth.asked = 0;
  auth.rotated = 0;
  auth.sessions.clear();
  await page.route(
    (url) => ![one.origin, two.origin].includes(url.origin),
    (route) => route.abort(),
  );
});

const put = (context: BrowserContext, cookies: Record<string, string>) =>
  context.addCookies(
    Object.entries(cookies).map(([name, value]) => ({ name, value, url: one.origin, httpOnly: true, sameSite: "Lax" as const })),
  );
/** The browser as it is an hour after signing in: the access token has run out. */
const idle = (context: BrowserContext, s: { session: string; refresh: string }) =>
  put(context, { wl_access: auth.access(s.session, -5), wl_refresh: s.refresh });
/** The same, an hour later: the access token the browser holds now has run out. */
const hourLater = (context: BrowserContext, session: string) => put(context, { wl_access: auth.access(session, -5) });
const cookie = async (context: BrowserContext, name: string) => (await context.cookies()).find((c) => c.name === name);
const signedOut = (page: Page) => expect(page.getByTestId("signed-out")).toBeVisible();

test("a page is drawn signed in on the same request, and both cookies are renewed", async ({ page, context }) => {
  const s = auth.signIn(10 * DAY);
  await idle(context, s);
  const res = await page.request.get(`${one.origin}/`);
  const html = await res.text();
  expect(html).toContain('data-testid="home-characters"');
  expect(html).not.toContain("Sign in with Battle.net");
  expect(res.headers()["cache-control"]).toBe("private, no-store");
  const access = await cookie(context, "wl_access");
  const refresh = await cookie(context, "wl_refresh");
  for (const c of [access, refresh]) expect(c).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/", domain: "127.0.0.1" });
  // Twenty of the thirty days are left.
  expect(Math.abs((refresh?.expires ?? 0) - (Date.now() + 20 * DAY) / 1000)).toBeLessThan(60);
  expect(refresh?.value).not.toBe(s.refresh);
  // No token in what is drawn, for the page or for the router, nor in another header.
  const rsc = await page.request.get(`${one.origin}/me`, { headers: { rsc: "1" } });
  for (const t of [s.refresh, access?.value ?? "", refresh?.value ?? ""]) {
    expect(html).not.toContain(t);
    expect(await rsc.text()).not.toContain(t);
    for (const [name, value] of Object.entries(res.headers())) if (name !== "set-cookie") expect(value, name).not.toContain(t);
  }
  expect(auth.asked).toBe(1);
  await page.goto(`${one.origin}/me`);
  await expect(page.getByTestId("signout")).toBeVisible();
  expect(await page.evaluate(() => document.cookie)).toBe("");
});

test("an API call renews too, and a post keeps its body", async ({ page, context }) => {
  const s = auth.signIn();
  await idle(context, s);
  const shell = await page.request.get(`${one.origin}/api/shell`);
  expect(await shell.text()).toContain("Aaron");
  expect(shell.headers()["cache-control"]).toBe("private, no-store");
  expect(shell.headersArray().filter((h) => h.name.toLowerCase() === "set-cookie")).toHaveLength(2);
  await hourLater(context, s.session);
  const post = await page.request.post(`${one.origin}/api/plans`, { headers: { origin: one.origin }, data: { not: "a plan" } });
  expect([post.status(), await post.json()]).toEqual([400, { error: "bad-plan" }]);
  await hourLater(context, s.session);
  const recent = await page.request.get(`${one.origin}/api/me/recent`);
  expect([recent.status(), recent.headers()["cache-control"]]).toEqual([200, "private, no-store"]);
});

test("a static page that renews is not kept by a cache, and stays static for visitors", async ({ page, context, playwright }) => {
  await idle(context, auth.signIn());
  const res = await page.request.get(`${one.origin}/privacy`);
  expect(res.headers()["cache-control"]).toBe("private, no-store");
  expect(res.headers()["set-cookie"]).toContain("wl_refresh=");
  const visitor = await playwright.request.newContext();
  for (const path of ["/", "/privacy"]) {
    const plain = await visitor.get(`${one.origin}${path}`);
    expect(plain.headers()["x-nextjs-cache"]).toBe("HIT");
    expect(plain.headers()["set-cookie"]).toBeUndefined();
    expect(plain.headers()["cache-control"]).not.toContain("no-store");
  }
  await visitor.dispose();
});

test("ten requests at once on two servers end signed in, with one session", async ({ page, context }) => {
  const s = auth.signIn();
  await idle(context, s);
  const cookies = `wl_access=${auth.access(s.session, -5)}; wl_refresh=${s.refresh}`;
  const all = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      page.request.get(`${i % 2 ? one.origin : two.origin}/api/me/recent`, { headers: { cookie: cookies } }),
    ),
  );
  expect(all.map((r) => r.status())).toEqual(Array(10).fill(200));
  expect([...auth.sessions.keys()]).toEqual([s.session]);
  expect(auth.rotated).toBe(1);
  // What the browser kept works for the next request, and an hour later.
  for (let i = 0; i < 2; i++) {
    expect((await page.request.get(`${one.origin}/api/me/recent`)).status()).toBe(200);
    await hourLater(context, s.session);
  }
  expect(auth.sessions.size).toBe(1);
});

const AHEAD: Record<string, string>[] = [
  { rsc: "1", "next-router-prefetch": "1" },
  { rsc: "1", "next-router-prefetch": "1", "next-router-segment-prefetch": "/_tree" },
];

test("a link fetched ahead does not renew", async ({ page, context }) => {
  await idle(context, auth.signIn());
  for (const headers of AHEAD) {
    const res = await page.request.get(`${one.origin}/characters`, { headers });
    expect(res.headers()["set-cookie"]).toBeUndefined();
  }
  expect(auth.asked).toBe(0);
});

test("`/` fetched ahead is the signed-in page, under its own address, and nothing fetched ahead holds a token", async ({ page, context }) => {
  const s = auth.signIn();
  await put(context, { wl_access: s.access, wl_refresh: s.refresh });
  for (const headers of [{ rsc: "1" }, ...AHEAD]) {
    for (const path of ["/", "/?c=00000001-0000-4000-8000-000000000000", "/characters", "/me", "/privacy"]) {
      const res = await page.request.get(`${one.origin}${path}`, { headers });
      const sent = JSON.stringify(res.headers()) + (await res.text());
      for (const t of [s.access, s.refresh]) expect(sent, path).not.toContain(t);
      // A rewritten query is what the router takes for the address's: it must not lose `c`.
      expect(res.headers()["x-nextjs-rewritten-query"], path).toBeUndefined();
      if (path.startsWith("/?") || path === "/") expect(res.headers()["x-nextjs-cache"], path).toBeUndefined();
    }
  }
});

test("what was fetched ahead with a run-out token is not what a click shows", async ({ page, context }) => {
  const s = auth.signIn();
  await put(context, { wl_access: s.access, wl_refresh: s.refresh });
  await page.goto(`${one.origin}/privacy`);
  await hourLater(context, s.session);
  // The server cannot tell who is asking then, so what it sends ahead must hold no page.
  const nav = page.getByRole("navigation", { name: "Site" });
  for (const path of ["/characters", "/characters?view=all", "/me", "/me?signin=ok"]) {
    for (const headers of AHEAD) {
      const body = await (await page.request.get(`${one.origin}${path}`, { headers })).text();
      expect(body, path).not.toContain("Sign in with Battle.net");
    }
  }
  expect(auth.asked).toBe(0);
  await nav.locator('a[href="/characters"]').first().hover({ force: true });
  await nav.locator('a[href="/characters"]').first().click({ force: true });
  await expect(page).toHaveURL(`${one.origin}/characters`);
  await expect(page.locator("main")).toContainText("Aaron");
  expect(auth.asked).toBe(1);
});

for (const [what, start] of [
  ["a refresh token Supabase refuses", () => ({ ...auth.signIn(), refresh: "refresh00000" })],
  ["a sign-in 30 days old", () => auth.signIn(30 * DAY + 1000)],
] as const) {
  test(`${what} signs out cleanly, once`, async ({ page, context }) => {
    await idle(context, start());
    await page.goto(`${one.origin}/me`);
    await signedOut(page);
    expect(await context.cookies()).toEqual([]);
    await page.goto(`${one.origin}/`);
    await expect(page.getByTestId("home-signin")).toBeVisible();
    expect(auth.asked).toBe(1);
  });
}

test("made-up cookies cost Supabase nothing, and go", async ({ page, context }) => {
  const s = auth.signIn();
  const stranger = new AuthStandIn();
  stranger.url = auth.url;
  const forged = stranger.access(s.session, -5);
  const tries: Record<string, string>[] = [{ wl_refresh: s.refresh }, { wl_access: forged, wl_refresh: s.refresh }];
  for (const cookies of tries) {
    await put(context, cookies);
    await page.goto(`${one.origin}/me`);
    await signedOut(page);
    expect(await context.cookies()).toEqual([]);
  }
  expect(auth.asked).toBe(0);
});

test("Sign out with a run-out access token ends the session, and Back shows nothing", async ({ page, context }) => {
  const s = auth.signIn();
  await idle(context, s);
  await page.goto(`${one.origin}/characters`);
  await expect(page.getByText("Aaron").first()).toBeAttached();
  await page.goto(`${one.origin}/me`);
  await expect(page.getByTestId("signout")).toBeVisible();
  await hourLater(context, s.session);
  await page.getByTestId("signout").click();
  await signedOut(page);
  expect(auth.sessions.size).toBe(0);
  expect(await context.cookies()).toEqual([]);
  await page.goBack();
  await expect(page.getByTestId("signout")).toHaveCount(0);
  await page.goto(`${one.origin}/me`);
  await page.goBack();
  await expect(page.getByText("Aaron")).toHaveCount(0);
});

test("when the session cannot be ended, the sign-in can still be removed from this browser", async ({ page, context }) => {
  const s = auth.signIn();
  await idle(context, s);
  await page.goto(`${one.origin}/me`);
  // The access token still works for the page; ending the session does not.
  auth.mode = "down";
  await page.getByTestId("signout").click();
  await expect(page.getByTestId("signout-failed")).toContainText("you are still signed in");
  expect(await cookie(context, "wl_refresh")).toBeDefined();
  await page.getByTestId("signout-anyway").click();
  await signedOut(page);
  expect(await context.cookies()).toEqual([]);
  expect(auth.sessions.size).toBe(1);
});

// Last, because each leaves its server not asking for ten seconds.
test("an auth server that is down or silent costs one short wait, and keeps the cookies", async ({ page, context }) => {
  const s = auth.signIn();
  await idle(context, s);
  for (const [site, mode] of [[one, "down"], [two, "silent"]] as const) {
    auth.mode = mode;
    const from = Date.now();
    await page.goto(`${site.origin}/me`);
    await signedOut(page);
    expect(Date.now() - from).toBeLessThan(6000);
    const next = Date.now();
    expect((await page.request.get(`${site.origin}/me`)).status()).toBe(200);
    expect(Date.now() - next).toBeLessThan(1500);
    const out = await page.request.post(`${site.origin}/api/auth/signout`, { headers: { origin: site.origin } });
    expect(out.status()).toBe(502);
    expect((await cookie(context, "wl_refresh"))?.value).toBe(s.refresh);
  }
  auth.mode = "up";
  await expect
    .poll(async () => (await page.request.get(`${one.origin}/api/me/recent`)).status(), { timeout: 20_000 })
    .toBe(200);
});
