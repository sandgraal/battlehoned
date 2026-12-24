import { NextRequest } from "next/server";
import { type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ACCESS_COOKIE } from "@/lib/sessioncookies";
import { PRIVATE_PATHS } from "@/lib/headers";

// M31-16: what `/`, `/me` and the menu do for a signed-in player. The database
// is a stand-in and every row is constructed; nothing leaves the test.

const TOKEN = "alice.token.value";
const USER = "aaaaaaaa-0000-0000-0000-000000000001";
const LAPTOP = "00000000-0000-4000-8000-00000000000a";

type Row = Record<string, unknown>;

let tables: Record<string, Row[]> = {};
let broken: string | null = null;
let cookie: string | undefined;

function query(table: string): object {
  const answer = () =>
    table === broken ? { data: null, error: { message: "boom" } } : { data: [...(tables[table] ?? [])], error: null };
  const q = {
    eq: () => q,
    in: () => q,
    order: () => q,
    limit: () => q,
    then: (done: (v: unknown) => unknown) => Promise.resolve(answer()).then(done),
  };
  return q;
}

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      getUser: (t: string) =>
        Promise.resolve(
          t === TOKEN ? { data: { user: { id: USER } }, error: null } : { data: { user: null }, error: new Error("no") },
        ),
    },
    from: (table: string) => ({ select: () => query(table) }),
  }),
}));

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: (name: string) => (name === "__Host-wl_access" && cookie ? { value: cookie } : undefined) }),
  headers: () => Promise.resolve(new Headers()),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

const Home = (await import("@/app/page")).default;
const SignedInHome = (await import("@/app/home-signed-in/page")).default;
const { SignedInPanel } = await import("@/components/account/SignedInPanel");
const { menuCharacter } = await import("@/lib/firstcharacter");
const { computerSends } = await import("@/lib/connected");
const { proxy } = await import("@/proxy");
const config = { url: "https://example.supabase.co", publishableKey: "sb_publishable_constructed" };

const html = (node: ReactNode) => renderToStaticMarkup(node);
const home = async () => html(await SignedInHome());
/** A computer of hers that is connected, and whether it has sent. */
const computer = (sent: boolean, revoked: string | null = null) => ({
  devices: [{ id: LAPTOP, revoked_at: revoked }],
  sync_log: sent ? [{ device_id: LAPTOP }] : [],
});

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", config.url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", config.publishableKey);
  cookie = undefined;
  broken = null;
  tables = {};
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the home page", () => {
  it("asks a signed-out visitor to sign in and to set up", async () => {
    for (const out of [html(<Home />), await home()]) {
      expect(out).toContain('data-testid="home-signin"');
      expect(out).toContain("Set up your computer");
      expect(out).not.toContain('data-testid="home-characters"');
    }
    cookie = "expired.token.value";
    expect(await home()).toContain('data-testid="home-signin"');
  });

  it("asks a signed-in player without a computer to set up, not to sign in", async () => {
    cookie = TOKEN;
    const out = await home();
    expect(out).toContain('data-testid="home-characters"');
    expect(out).not.toContain("/api/auth/bnet/start");
    expect(out).not.toContain("Sign in with Battle.net");
    expect(out).toContain("Done: you are signed in.");
    expect(out).toContain('href="/me#setup"');
    expect(out).toContain("need the app on your computer");
    // The layout is the same page.
    expect(out).toContain('data-testid="home-leads"');
  });

  it("asks a player with a connected computer for neither", async () => {
    cookie = TOKEN;
    tables = computer(true);
    const out = await home();
    expect(out).not.toContain("/api/auth/bnet/start");
    expect(out).not.toContain('href="/me#setup"');
    expect(out).toContain("Done: your computer is connected.");
  });
});

describe("whether a computer is connected", () => {
  it.each([
    ["one that has sent", computer(true), true],
    ["one that has sent nothing yet", computer(false), false],
    ["one that was removed", computer(true, "2026-12-01T00:00:00Z"), false],
    ["none", {}, false],
  ])("%s", async (_what, rows, expected) => {
    tables = rows;
    expect(await computerSends(config, TOKEN)).toBe(expected);
  });

  it("is no when it cannot be read", async () => {
    tables = computer(true);
    broken = "devices";
    expect(await computerSends(config, TOKEN)).toBe(false);
  });
});

describe("the setup steps on My account", () => {
  const panel = (connected: boolean) =>
    html(<SignedInPanel account={{ characters: [] }} justSignedIn={false} site={null} connected={connected} />);

  it("stay open until a computer has sent", () => {
    const out = panel(false);
    expect(out).toContain("Set up your computer");
    expect(out).not.toContain('data-testid="setup-fold"');
    expect(out).toContain('data-testid="characters-none"');
  });

  it("are folded, closed, once one has", () => {
    const out = panel(true);
    expect(out).toContain('<details class="panel" id="setup" data-testid="setup-fold"><summary>Set up another computer');
    expect(out).not.toContain("Set up your computer</h2>");
  });
});

describe("the character the menu opens", () => {
  const who = (id: string, name: string, level: number | null, snapshot_at: string | null) => ({
    id,
    name,
    realm: "Testrealm",
    level,
    snapshot_at,
  });
  // As the database answers: by name.
  const aaron = who("a", "Aaron", 2, "2026-12-01T10:00:00Z");
  const mia = who("m", "Mia", 60, null);
  const zed = who("z", "Zed", 38, "2026-12-23T10:00:00+00:00");

  const opens = async (...characters: Row[]) => {
    cookie = TOKEN;
    tables = { characters };
    return menuCharacter();
  };

  it("is the one played last, by the newest save", async () => {
    expect(await opens(aaron, mia, zed)).toBe("z");
  });

  it("is the next one played once that character is gone", async () => {
    expect(await opens(aaron, mia)).toBe("a");
  });

  it("is the highest level when no save is known, then by name", async () => {
    expect(await opens(who("b", "Bea", 12, null), mia)).toBe("m");
    expect(await opens(who("b", "Bea", null, null), who("c", "Cal", null, null))).toBe("b");
  });

  // `battlehoned move` rewrote five saves 2 ms apart (M31-16b).
  const rewritten = (name: string, level: number, ms: number) =>
    who(name, name, level, `2026-12-23T15:50:28.${String(ms).padStart(3, "0")}+00:00`);

  it("is the highest level when the saves were all written at once", async () => {
    const rows = [11, 2, 38, 1, 2].map((level, i) => rewritten("abcde"[i] as string, level, i * 2));
    expect(await opens(...rows)).toBe("c");
  });

  it("is still a low level character played later", async () => {
    const later = who("low", "Low", 3, "2026-12-23T16:30:00+00:00");
    expect(await opens(rewritten("a", 38, 0), rewritten("b", 11, 2), later)).toBe("low");
  });

  it("takes a chain of saves 50 s apart as one moment, and a longer gap as two", async () => {
    const at = (id: string, level: number, time: string) => who(id, id, level, `2026-12-23T${time}Z`);
    expect(await opens(at("a", 38, "10:00:00"), at("b", 5, "10:00:50"), at("c", 2, "10:01:40"))).toBe("a");
    expect(await opens(at("a", 38, "10:00:00"), at("b", 5, "10:01:01"))).toBe("b");
  });

  it("puts a character with no known save last, whatever its level", async () => {
    expect(await opens(mia, aaron)).toBe("a");
  });

  it("is none for a player with no character", async () => {
    expect(await opens()).toBeNull();
  });
});

describe("how `/` is served", () => {
  const rewritten = async (path: string, withCookie: boolean) => {
    const request = new NextRequest(`https://example.test${path}`, {
      headers: withCookie ? { cookie: `__Host-${ACCESS_COOKIE}=${TOKEN}` } : {},
    });
    return (await proxy(request)).headers.get("x-middleware-rewrite");
  };

  it("draws it for a visitor with a session cookie, and leaves it static without", async () => {
    expect(await rewritten("/", true)).toBe("https://example.test/home-signed-in");
    expect(await rewritten("/", false)).toBeNull();
    expect(await rewritten("/privacy", true)).toBeNull();
    expect(PRIVATE_PATHS).toContain("/home-signed-in");
  });
});
