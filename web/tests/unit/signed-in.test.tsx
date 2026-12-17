import { isValidElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import addonsCheck from "../../fixtures/reports/addons-check.json";
import addonsList from "../../fixtures/reports/addons-list.json";
import kbBinds from "../../fixtures/keybinds/constructed/binds-list.json";
import trends from "../../fixtures/practice/sandbox/log-practice-trends.json";
import market from "../../fixtures/practice/sandbox/market-history.json";
import snap from "../../fixtures/practice/sandbox/snap-list.json";
import state from "../../fixtures/practice/sandbox/state-plan.json";
import gear from "../../fixtures/reports/char-gear.json";
import twink from "../../fixtures/reports/char-twink.json";
import type { LiveSetup } from "@/lib/live";
import type { PlanSetup } from "@/lib/plans";

// M27-30: every player page as a signed-out visitor, as its player, and as
// another player asking for that character. The database is a stand-in that
// keeps row-level security's rule (a token reads its own player's rows);
// nothing leaves the test (ADR-0012). The rows around the fixture bodies are
// constructed.

const ALICE = { token: "alice.token.value", id: "aaaaaaaa-0000-0000-0000-000000000001" };
const BOB = { token: "bob.token.value", id: "bbbbbbbb-0000-0000-0000-000000000002" };
const HERS = "11111111-2222-3333-4444-555555555555";
const HIS = "99999999-8888-7777-6666-555555555555";
const MATCH = "33333333-4444-5555-6666-777777777777";
/** The name her pages draw, from the synced gear report. */
const NAME = gear.body.first_name;

type Row = Record<string, unknown>;
type Keys<T> = T extends unknown ? keyof T : never;

const report = (owner: string, character: string, kind: string, body: unknown): Row => ({
  player_id: owner,
  character_id: character,
  kind,
  schema_version: "0123456789abcdef",
  body,
  synced_at: "2026-12-14T12:00:00Z",
});

const character = (owner: string, id: string, name: string): Row => ({
  id,
  player_id: owner,
  name,
  realm: "Testrealm",
  region: "us",
  class_name: "WARLOCK",
  level: 29,
  claimed: true,
});

const TABLES: Record<string, Row[]> = {
  characters: [character(ALICE.id, HERS, "Alicechar"), character(BOB.id, HIS, "Bobchar")],
  bnet_listed: [],
  reports: [
    report(ALICE.id, HERS, "char gear", gear.body),
    report(ALICE.id, HERS, "char twink", twink.body),
    report(ALICE.id, HERS, "binds list", kbBinds.body),
    report(ALICE.id, HERS, "log practice-trends", trends.body),
    report(ALICE.id, HERS, "state plan", state.body),
    report(ALICE.id, HERS, "snap list", snap.body),
    report(ALICE.id, HERS, "market history", market.body),
    report(ALICE.id, HERS, "addons list", addonsList.body),
    report(ALICE.id, HERS, "addons check", addonsCheck.body),
  ],
  matches: [
    {
      id: MATCH,
      player_id: ALICE.id,
      character_id: HERS,
      match_id: "a".repeat(64),
      map_name: "Warsong Gulch",
      bracket: "20-29",
      level: 29,
      started_at: "2026-12-14T10:00:00+00:00",
      duration_seconds: 900,
      result: "win",
      status: "final",
      damage: 12345,
      healing: 0,
      killing_blows: 3,
      deaths: 1,
      classes: [{ class_name: "MAGE", opponents: 1, wins: 2, losses: 1 }],
      summary: { opponents: [{ name: "Secretfoe", class_name: "MAGE", fights: 3, wins: 2, losses: 1 }] },
    },
  ],
};

const made: { url: string; key: string; token: string | null }[] = [];
let cookie: string | undefined;

function ownerOf(token: string | null): string | null {
  return [ALICE, BOB].find((p) => p.token === token)?.id ?? null;
}

/** A table the stand-in answers with an error, for one test. */
let broken: string | null = null;

function query(rows: Row[], columns: string, table = "") {
  const answer = () =>
    table !== "" && table === broken
      ? { data: null, error: { message: "boom" } }
      : {
          data: columns.includes("summary->opponents")
            ? rows.map((r) => ({ ...r, summary: undefined, opponents: (r.summary as Row).opponents }))
            : rows,
          error: null,
        };
  const q = {
    eq: (column: string, value: unknown) => query(rows.filter((r) => r[column] === value), columns, table),
    in: (column: string, values: unknown[]) => query(rows.filter((r) => values.includes(r[column])), columns, table),
    order: () => q,
    range: (from: number, to: number) => query(rows.slice(from, to + 1), columns, table),
    limit: (n: number) => query(rows.slice(0, n), columns, table),
    then: (done: (v: ReturnType<typeof answer>) => unknown, failed?: (e: unknown) => unknown) =>
      Promise.resolve(answer()).then(done, failed),
  };
  return q;
}

vi.mock("@supabase/supabase-js", () => ({
  createClient: (url: string, key: string, options?: { global?: { headers?: Record<string, string> } }) => {
    const token = options?.global?.headers?.Authorization?.replace(/^Bearer /, "") ?? null;
    made.push({ url, key, token });
    const me = ownerOf(token);
    return {
      auth: {
        getUser: (t: string) => {
          const id = ownerOf(t);
          return Promise.resolve(
            id ? { data: { user: { id } }, error: null } : { data: { user: null }, error: new Error("bad token") },
          );
        },
      },
      from: (table: string) => ({
        select: (columns: string) => query((TABLES[table] ?? []).filter((r) => r.player_id === me), columns, table),
      }),
      rpc: () => Promise.resolve({ data: null, error: null }),
    };
  },
}));

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: (name: string) => (name === "wl_access" && cookie ? { value: cookie } : undefined) }),
  headers: () => Promise.resolve(new Headers()),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  usePathname: () => "/",
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

const CharacterPage = await import("@/app/c/[id]/page");
const Keybinds = await import("@/app/c/[id]/keybinds/page");
const Sheet = await import("@/app/c/[id]/keybinds/sheet/page");
const Readiness = await import("@/app/c/[id]/readiness/page");
const Talents = await import("@/app/c/[id]/talents/page");
const Timeline = await import("@/app/c/[id]/timeline/page");
const Simc = await import("@/app/c/[id]/simc/page");
const Practice = await import("@/app/c/[id]/practice/page");
const Codex = await import("@/app/c/[id]/codex/page");
const State = await import("@/app/c/[id]/state/page");
const Addons = await import("@/app/addons/page");
const Backups = await import("@/app/backups/page");
const Economy = await import("@/app/economy/page");
const Me = await import("@/app/me/page");
const Characters = await import("@/app/characters/page");
const Recent = await import("@/app/api/me/recent/route");
const { getAddons } = await import("@/lib/addons-data");
const { getKeySources } = await import("@/lib/characters");
const { dataSource } = await import("@/lib/data");
const { liveSetup, planSetup } = await import("@/lib/player");

async function html(node: ReactNode): Promise<string> {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return new Response(stream).text();
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

const CHARACTER_PAGES = [
  ["/c/[id]", CharacterPage, "character-page"],
  ["/c/[id]/keybinds", Keybinds, "keybinds-page"],
  ["/c/[id]/keybinds/sheet", Sheet, "cheat-sheet"],
  ["/c/[id]/readiness", Readiness, "readiness-page"],
  ["/c/[id]/talents", Talents, "talents-page"],
  ["/c/[id]/timeline", Timeline, "timeline-page"],
  ["/c/[id]/simc", Simc, "simc-page"],
  ["/c/[id]/practice", Practice, "practice-page"],
  ["/c/[id]/codex", Codex, "codex"],
  ["/c/[id]/state", State, "state-page"],
] as const;

const ME = { searchParams: Promise.resolve({}) };
/** Every page takes these; `/economy` reads them from M27-16 on. */
const anyPage = (page: { default: unknown }) => (page.default as (props: typeof ME) => Promise<ReactNode>)(ME);

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_constructed");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_constructed");
  cookie = undefined;
  made.length = 0;
  broken = null;
});

afterEach(() => {
  vi.unstubAllEnvs();
  // Whatever a test did, nothing asked with the service key.
  for (const client of made) expect(client.key).toBe("sb_publishable_constructed");
});

describe.each(CHARACTER_PAGES)("%s", (_path, page, testId) => {
  it("shows a signed-out visitor the sign-in words and reads nothing", async () => {
    const out = await html(await page.default(params(HERS)));
    expect(out).toContain('data-testid="signed-out"');
    expect(out).not.toContain(NAME);
    expect(made.filter((c) => c.token !== null)).toEqual([]);
  });

  it("shows the player their own character", async () => {
    cookie = ALICE.token;
    const out = await html(await page.default(params(HERS)));
    expect(out).toContain(`data-testid="${testId}"`);
    expect(out).not.toContain('data-testid="signed-out"');
    // Her synced reports, not an empty page: the gear report names her character.
    if (testId === "character-page") expect(out).toContain(NAME);
  });

  it("shows another player nothing", async () => {
    cookie = BOB.token;
    await expect(page.default(params(HERS))).rejects.toThrow("NOT_FOUND");
    // The title names nobody either.
    if ("generateMetadata" in page) {
      const meta = await page.generateMetadata(params(HERS));
      expect(JSON.stringify(meta)).not.toContain(NAME);
    }
  });

  it("takes an expired token for signed out", async () => {
    cookie = "expired.token.value";
    expect(await html(await page.default(params(HERS)))).toContain('data-testid="signed-out"');
  });
});

describe("the pages about the player", () => {
  it("/addons: signed out, own, and another player's", async () => {
    expect(await html(await Addons.default())).toContain('data-testid="signed-out"');
    cookie = ALICE.token;
    const hers = await getAddons("supabase");
    expect(hers).toMatchObject({ kind: "ok", syncedAt: "2026-12-14T12:00:00Z" });
    expect(hers.kind === "ok" && hers.flavors.map((f) => f.list !== null && f.check !== null)).toEqual([true]);
    expect(await html(await Addons.default())).not.toContain('data-testid="signed-out"');
    cookie = BOB.token;
    expect(await getAddons("supabase")).toEqual({ kind: "ok", flavors: [], syncedAt: null });
    expect(await html(await Addons.default())).not.toContain('data-testid="signed-out"');
  });

  it.each([
    ["/backups", Backups, "backups-page", "not-synced-snap-list"],
    ["/economy", Economy, "economy-page", "not-synced-market-history"],
  ] as const)("%s: signed out, own, and another player's", async (_path, page, testId, missing) => {
    expect(await html(await anyPage(page))).toContain('data-testid="signed-out"');
    cookie = ALICE.token;
    const hers = await html(await anyPage(page));
    expect(hers).toContain(`data-testid="${testId}"`);
    expect(hers).not.toContain(missing);
    cookie = BOB.token;
    expect(await html(await anyPage(page))).toContain(missing);
  });

  it("/characters: only a signed-in player gets the lab-addon Apply button", async () => {
    const signedOut = await html(await Characters.default());
    expect(signedOut).not.toContain('data-testid="apply-on-pc"');
    cookie = ALICE.token;
    const mine = await html(await Characters.default());
    expect(mine).toContain('data-testid="roster-advanced"');
    expect(mine).toContain('data-testid="apply-on-pc"');
    expect(mine).toContain("Install the lab-addon");
  });

  it("/me: signed out reads no match", async () => {
    const out = await html(await Me.default(ME));
    expect(out).toContain('data-testid="signed-out"');
    expect(out).not.toContain("Secretfoe");
    expect(await dataSource().getHistory()).toEqual({ kind: "signed-out" });
  });

  it("/me: the player's matches, opponents and recap link", async () => {
    cookie = ALICE.token;
    const out = await html(await Me.default(ME));
    expect(out).toContain('data-testid="signed-in"');
    expect(out).toContain('data-testid="history"');
    expect(out).toContain("Secretfoe");
    expect(out).toContain(`/r/${MATCH}`);
    expect(out).not.toContain('data-testid="live-off"');
  });

  it("/me: another player sees none of them", async () => {
    cookie = BOB.token;
    const out = await html(await Me.default(ME));
    expect(out).toContain('data-testid="history"');
    expect(out).not.toContain("Secretfoe");
    expect(out).not.toContain(MATCH);
  });

  it("gives one character's matches to its practice page", async () => {
    cookie = ALICE.token;
    const one = await dataSource().getHistory(HERS);
    expect(one.kind === "ok" && one.history.matches).toHaveLength(1);
    const other = await dataSource().getHistory(HIS);
    expect(other.kind === "ok" && other.history.matches).toEqual([]);
  });

  it("offers the keys of the player's own other characters only", async () => {
    cookie = ALICE.token;
    expect((await getKeySources(HIS)).map((s) => s.id)).toEqual([HERS]);
    expect(await getKeySources(HERS)).toEqual([]);
    cookie = BOB.token;
    expect(await getKeySources(HIS)).toEqual([]);
  });

  it("shows Apply on my PC on the player's own addons", async () => {
    expect(await html(await Addons.default())).not.toContain("Apply on my PC");
    cookie = ALICE.token;
    expect(await html(await Addons.default())).toContain("Apply on my PC");
  });

  it("/me: the account stays when the matches cannot be read", async () => {
    cookie = ALICE.token;
    broken = "matches";
    const out = await html(await Me.default(ME));
    expect(out).toContain('data-testid="signed-in"');
    expect(out).toContain('data-testid="matches-unavailable"');
    expect(out).not.toContain('data-testid="history"');
    expect(out).not.toContain("Secretfoe");
  });

  it("turns Apply on my PC and the live list on for a session alone", async () => {
    expect(await planSetup()).toEqual({ kind: "off" });
    expect(await liveSetup()).toEqual({ kind: "off", reason: "signed-out" });
    cookie = ALICE.token;
    // Exactly this and nothing more: no token, key or id goes to the browser.
    expect(await planSetup()).toEqual({ kind: "on" });
    expect(await liveSetup()).toEqual({ kind: "on" });
  });
});

// ─── the session cookie never reaches the browser ─────────────────────────

/**
 * Every string a server render hands on: each element's props, which is what a
 * client component receives, with the server components under it called in
 * turn. A client component cannot be called outside a render (its hooks
 * throw); its props are already collected by then.
 */
async function handedOn(node: unknown, seen: string[] = []): Promise<string> {
  if (typeof node === "string") seen.push(node);
  else if (Array.isArray(node)) for (const child of node) await handedOn(child, seen);
  else if (isValidElement(node)) {
    const props = node.props as Record<string, unknown>;
    await handedOn(props, seen);
    if (typeof node.type === "function") {
      let inner: unknown = null;
      try {
        inner = await (node.type as (p: unknown) => unknown)(props);
      } catch {
        // A client component.
      }
      await handedOn(inner, seen);
    }
  } else if (typeof node === "object" && node !== null) {
    for (const value of Object.values(node)) await handedOn(value, seen);
  }
  return seen.join("\n");
}

// A token in either setup type fails to compile.
export const NO_TOKEN_IN_SETUPS: "accessToken" extends Keys<PlanSetup> | Keys<LiveSetup> ? never : true = true;

// The walk calls every component, which takes a few seconds on a loaded machine.
describe("the session cookie", { timeout: 30_000 }, () => {
  // React logs each client component called outside a render.
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => undefined));
  afterEach(() => void vi.restoreAllMocks());

  it.each([
    ["/addons", () => Addons.default(), "Apply on my PC"],
    ["/backups", () => Backups.default(), "backups-page"],
    ["/c/[id]/keybinds", () => Keybinds.default(params(HERS)), "keybinds-page"],
    ["/me", () => Me.default(ME), "Secretfoe"],
  ] as const)("is in nothing %s sends", async (_path, render, shows) => {
    cookie = ALICE.token;
    const page = await render();
    const out = await html(page);
    expect(out).toContain(shows);
    expect(out).not.toContain(ALICE.token);
    expect(await handedOn(await render())).not.toContain(ALICE.token);
  });

  it("would be found if a page passed it on", async () => {
    const Client: (props: { setup: unknown }) => null = () => null;
    const Server = () => Promise.resolve(<Client setup={{ token: ALICE.token }} />);
    expect(await handedOn(<Server />)).toContain(ALICE.token);
    // And the walk reaches the pages' nested server components.
    cookie = ALICE.token;
    expect(await handedOn(await Me.default(ME))).toContain("Secretfoe");
  });
});

// ─── the two routes ───────────────────────────────────────────────────────

describe("GET /api/me/recent", () => {
  const ask = (who?: string) =>
    Recent.GET(
      new Request("https://site.example/api/me/recent", who ? { headers: { cookie: `wl_access=${who}` } } : {}),
    );

  it("gives the player their own rows, private and uncached, without the summary's names", async () => {
    const reply = await ask(ALICE.token);
    expect(reply.status).toBe(200);
    expect(reply.headers.get("cache-control")).toBe("private, no-store");
    const text = await reply.text();
    // The stand-in ignores the column list, so this is the route's own cut.
    expect(text).not.toContain("Secretfoe");
    expect(text).not.toContain("player_id");
    const body = JSON.parse(text) as { rows: Row[] };
    expect(body.rows.map((r) => r.id)).toEqual([MATCH]);
    const asked = await ask(BOB.token);
    expect(await asked.json()).toEqual({ rows: [] });
  });

  it("refuses a visitor with no session, and says nothing of a failing database", async () => {
    for (const who of [undefined, "expired.token.value"]) {
      const reply = await ask(who);
      expect(reply.status).toBe(401);
      expect(reply.headers.get("cache-control")).toBe("private, no-store");
    }
    broken = "matches";
    const reply = await ask(ALICE.token);
    expect(reply.status).toBe(502);
    expect(await reply.json()).toEqual({ error: "unavailable" });
  });
});
