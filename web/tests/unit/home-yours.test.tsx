import { type ReactNode } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import twink from "../../fixtures/character/level-30/char-twink.json";
import gear from "../../fixtures/character/level-30/char-gear.json";
import coach from "../../fixtures/reports/binds-coach.json";
import check from "../../fixtures/reports/macros-check.json";
import macros from "../../fixtures/reports/macros-list.json";
import snap from "../../fixtures/reports/snap-list.json";
import binds from "../../fixtures/reports/binds-list.json";
import held_keys from "../../fixtures/reports/char-binds.json";
import spells from "../../fixtures/reports/char-spells.json";

// M31-17: `/` for a signed-in player. The database is a stand-in, every row is
// constructed around the site's own report fixtures, and nothing leaves the test.

const TOKEN = "alice.token.value";
const USER = "aaaaaaaa-0000-0000-0000-000000000001";
const LAST = "00000002-0000-4000-8000-000000000000";
const OLD = "00000001-0000-4000-8000-000000000000";
const MATCH = "00000003-0000-4000-8000-000000000000";

type Row = Record<string, unknown>;

let tables: Record<string, Row[]> = {};
/** Which read is refused: a table, or `reports:<kind>` for a reports read naming it. */
let broken: string[] = [];
let reads: { table: string; columns: string }[] = [];
let held: unknown = null;

function query(table: string, columns: string): object {
  reads.push({ table, columns });
  const where: [string, string[]][] = [];
  const answer = () => {
    const kinds = where.find(([column]) => column === "kind")?.[1] ?? [];
    if (broken.includes(table) || kinds.some((k) => broken.includes(`${table}:${k}`))) {
      return { data: null, error: { message: "boom" } };
    }
    const data = (tables[table] ?? []).filter((row) =>
      where.every(([column, values]) => !(column in row) || values.includes(row[column] as string)),
    );
    return { data, error: null };
  };
  const q = {
    eq: (column: string, value: string) => (where.push([column, [value]]), q),
    in: (column: string, values: string[]) => (where.push([column, values]), q),
    order: () => q,
    range: () => q,
    then: (done: (v: unknown) => unknown) => Promise.resolve(answer()).then(done),
  };
  return q;
}

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: { getUser: () => Promise.resolve({ data: { user: { id: USER } }, error: null }) },
    from: (table: string) => ({ select: (columns: string) => query(table, columns) }),
  }),
}));

vi.mock("@/lib/blizzard", async (original) => ({
  ...(await original()),
  cachedLookup: () => held,
}));

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: (name: string) => (name === "wl_access" ? { value: TOKEN } : undefined) }),
  headers: () => Promise.resolve(new Headers()),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

const SignedInHome = (await import("@/app/home-signed-in/page")).default;
const ReadinessPage = (await import("@/app/c/[id]/readiness/page")).default;
const KeybindsPage = (await import("@/app/c/[id]/keybinds/page")).default;
const { demoLookup } = await import("@/lib/demoblizzard");

async function html(node: ReactNode): Promise<string> {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

const home = async (c?: string) => html(await SignedInHome({ searchParams: Promise.resolve(c ? { c } : {}) }));

const who = (id: string, name: string, level: number, snapshot_at: string) => ({
  id,
  player_id: USER,
  name,
  realm: "Testrealm",
  region: "us",
  class_name: "WARLOCK",
  level,
  snapshot_at,
});
const report = (kind: string, source: { body: unknown }, character_id = LAST) => ({
  character_id,
  kind,
  body: source.body,
  synced_at: "2026-12-14T12:00:00Z",
});
const match = {
  id: MATCH,
  match_id: "m-1",
  character_id: LAST,
  map_name: "Warsong Gulch",
  bracket: "30-39",
  started_at: "2026-12-20T20:00:00Z",
  duration_seconds: 600,
  result: "win",
  status: "final",
  damage: 1000,
  healing: 0,
  killing_blows: 3,
  deaths: 1,
};
const characters = [who(OLD, "Aaron", 2, "2026-12-01T10:00:00Z"), who(LAST, "Zed-Crownwarden", 30, "2026-12-23T10:00:00Z")];
const everything = (): Record<string, Row[]> => ({
  characters,
  bnet_listed: [{ region: "us", name: "Listed-One" }],
  reports: [
    report("char gear", gear),
    report("char twink", twink),
    report("binds coach", coach),
    report("macros list", macros),
    report("macros check", check),
    report("snap list", snap),
  ],
  matches: [match],
  plans: [],
});

const asked = vi.fn(() => Promise.reject(new Error("no request leaves the test")));

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_constructed");
  vi.stubGlobal("fetch", asked);
  asked.mockClear();
  tables = {};
  broken = [];
  reads = [];
  held = null;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("signed in with no character at all", () => {
  it("says so, offers the one setup step and reads nothing more", async () => {
    const out = await home();
    expect(out).toContain('data-testid="roster-none"');
    expect(out.match(/data-testid="setup-button"/g)).toHaveLength(1);
    expect(out).not.toContain('data-testid="home-match"');
    expect(out).not.toContain("Sign in with Battle.net");
    expect(reads.map((r) => r.table)).toEqual(["characters", "bnet_listed"]);
  });
});

describe("signed in with characters from Blizzard only", () => {
  beforeEach(() => {
    tables = { bnet_listed: [{ region: "us", name: "Listed-One" }, { region: "us", name: "Listed-Two" }] };
  });

  it("shows their cards and the one setup step, and asks Blizzard for nothing", async () => {
    const out = await home();
    expect(out).toMatch(/<h1[^>]*><a [^>]*>Listed One<\/a><\/h1>/);
    expect(out).toContain("Listed Two");
    expect(out.match(/data-testid="setup-button"/g)).toHaveLength(1);
    expect(out).not.toContain('data-testid="home-next"');
    expect(out).not.toContain('data-testid="home-match"');
    expect(asked).not.toHaveBeenCalled();
  });

  it("adds the first one's readiness when this server already holds its lookup", async () => {
    held = await demoLookup({ region: "us", first: "Constructed", second: "Example" });
    const out = await home();
    expect(out).toContain('data-testid="listed-profile"');
    expect(out).toContain('data-testid="home-next"');
    expect(out).toContain('href="/characters/listed/us/Listed%20One#ready-slot-');
    expect(asked).not.toHaveBeenCalled();
  });
});

describe("signed in with a synced character", () => {
  beforeEach(() => {
    tables = everything();
  });

  it("opens on the character played last, its next steps and the three cards", async () => {
    const out = await home();
    expect(out).toContain('data-testid="char-banner"');
    expect(out).toMatch(new RegExp(`data-testid="char-name"><a href="/c/${LAST}">`));
    expect(out).toContain('data-testid="home-switch"');
    expect(out).toContain(`href="/?c=${OLD}"`);
    expect(out).toContain("Do next");
    expect(out).toContain("Warsong Gulch");
    expect(out).toContain(`href="/c/${LAST}/matches/m-1"`);
    expect(out).toContain("Back up now");
    expect(out).toContain('dateTime="2026-12-14T08:52:43.565Z"'.slice(0, 30));
    expect(out).toContain(`href="/c/${LAST}/keybinds"`);
    expect(out).toContain("Listed One");
    expect(out).not.toContain('data-testid="setup-button"');
    expect(out).not.toContain("Sign in with Battle.net");
    expect(out).not.toContain("For your whole adventure");
  });

  it("gives the percentage and the first three steps the readiness page gives", async () => {
    const out = await home();
    const full = await html(await ReadinessPage({ params: Promise.resolve({ id: LAST }) }));
    const percent = (s: string) => /data-testid="ready-percent">([^<]*)</.exec(s)?.[1];
    const steps = (s: string) =>
      [...s.matchAll(/data-testid="next-step">(.*?)<\/li>/g)].slice(0, 3).map((m) => String(m[1]).replace(/<[^>]*>/g, ""));
    expect(percent(out)).toMatch(/^\d+%$/);
    expect(percent(out)).toBe(percent(full));
    expect(steps(out)).toHaveLength(3);
    expect(steps(out)).toEqual(steps(full));
    expect(out).toContain(`href="/c/${LAST}/readiness#ready-slot-`);
  });

  it("reads a match without its summary, so no other player is named", async () => {
    await home();
    const read = reads.filter((r) => r.table === "matches");
    expect(read).toHaveLength(1);
    expect(read[0]?.columns).not.toMatch(/summary|opponents|killers/);
  });

  it("asks the database nine times and nothing else anything", async () => {
    await home();
    expect(reads.map((r) => r.table).sort()).toEqual(
      ["bnet_listed", "characters", "matches", "plans", "reports", "reports", "reports", "reports", "reports"],
    );
    expect(asked).not.toHaveBeenCalled();
  });

  it("switches to the character asked for, and ignores one that is not theirs", async () => {
    expect(await home(OLD)).toContain(`<a href="/c/${OLD}">Aaron</a></h1>`);
    expect(await home("00000009-0000-4000-8000-000000000000")).toContain('data-testid="char-banner"');
  });

  it("says in one line what is missing, with no matches, backups or keys yet", async () => {
    tables = { characters, reports: [report("char gear", gear)] };
    const out = await home();
    expect(out).toContain("No gear readiness for this character yet.");
    expect(out).toContain("No battlegrounds synced yet.");
    expect(out).toContain("Your backups show here once the app has sent them.");
    expect(out).toContain("Keys and macros show here once the app has sent them.");
    expect(out).not.toContain("Back up now");
    expect(out).not.toContain("cannot be shown");
  });

  it.each([
    ["matches", "Your last match", ["Do next", "Back up now"]],
    ["reports:char twink", "Gear readiness", ["Warsong Gulch", "Back up now"]],
    ["reports:binds coach", "Your keys and macros", ["Warsong Gulch", "Do next"]],
    ["reports:snap list", "Your backups", ["Warsong Gulch", "Do next"]],
    ["reports:char gear", "Its gear", ["Warsong Gulch", "Do next", "Back up now"]],
  ])("leaves the rest standing when %s cannot be read", async (read, what, rest) => {
    broken = [read];
    const out = await home();
    expect(out).toContain(`${what} cannot be shown now.`);
    for (const words of rest) expect(out).toContain(words);
  });

  it("still shows the last match and backup when the characters cannot be read", async () => {
    broken = ["characters"];
    const out = await home();
    expect(out).toContain("Your characters cannot be shown now.");
    expect(out).toContain("Warsong Gulch");
    expect(out).toContain("Back up now");
  });

  it("does not claim there are none when the listed cannot be read", async () => {
    tables = {};
    broken = ["bnet_listed"];
    const out = await home();
    expect(out).toContain("could not be read");
    expect(out).not.toContain('data-testid="roster-none"');
  });
});

describe("the keys card against the keys page", () => {
  const first = (s: string) => /href="\/c\/[^"]*\/keybinds#advice">([^<]*)</.exec(s)?.[1];
  const listed = (s: string) =>
    [...s.matchAll(/data-testid="advice-item"><p class="coach-title"><strong>([^<]*)</g)].map((m) => m[1]);
  it.each([
    ["the site's demo reports", [report("char gear", gear), report("binds coach", coach), report("macros list", macros), report("macros check", check)]],
    [
      "with the spellbook, the bindings and the keys the game held",
      [
        report("char gear", gear),
        report("char spells", spells),
        report("binds list", binds),
        report("char binds", held_keys),
        report("binds coach", coach),
        report("macros list", macros),
        report("macros check", check),
      ],
    ],
  ])("says what the keys page puts first, or that there is nothing: %s", async (_what, rows) => {
    tables = { characters, reports: rows };
    const out = await home();
    const page = await html(await KeybindsPage({ params: Promise.resolve({ id: LAST }) }));
    const titles = listed(page);
    expect(first(out)).toBe(titles[0]);
    const more = Number(/and (\d+) more to fix/.exec(out)?.[1] ?? 0);
    expect(titles.length).toBe(titles.length ? more + 1 : 0);
    if (!titles.length) expect(out).toContain("Nothing to fix first.");
  });
});

describe("what the review of M31-17 found", () => {
  beforeEach(() => {
    tables = everything();
  });

  it("says gear that was sent and cannot be read, not that none was sent", async () => {
    tables.reports = [report("char gear", { body: { constructed: true } })];
    const out = await home();
    expect(out).toContain("This report could not be read.");
    expect(out).not.toContain("No gear has been sent");
  });

  it("takes the newest match that reads, in the Matches page's order", async () => {
    tables.matches = [{ ...match, id: "not-a-uuid" }, match];
    expect(await home()).toContain("Warsong Gulch");
    tables.matches = [{ ...match, id: "not-a-uuid" }];
    expect(await home()).toContain("Your last match cannot be shown now.");
  });

  it("says on the other cards that they could not be read", async () => {
    broken = ["reports:char history"];
    expect(await home()).toMatch(/data-testid="roster-ilvl"><span[^>]*>could not be read/);
  });

  it("puts the listed characters in a fixed order", async () => {
    tables = { bnet_listed: [{ region: "us", name: "Listed-Two" }, { region: "us", name: "Listed-One" }] };
    const out = await home();
    expect(out.indexOf("Listed One")).toBeLessThan(out.indexOf("Listed Two"));
  });

  it("says what a part that has nothing yet needs, and reads nothing for what was never sent", async () => {
    tables = { characters };
    const out = await home();
    expect(out).toContain("Log in and out with the app running.");
    expect(out).toContain("Play one with the app running.");
    expect(reads.filter((r) => r.table === "reports")).toHaveLength(2);
    expect(reads.some((r) => r.table === "plans")).toBe(false);
  });
});

// Kept: the static page and this one share nothing of the visitor.
it("renders nothing of a player into the static page", async () => {
  const Home = (await import("@/app/page")).default;
  expect(renderToStaticMarkup(<Home />)).not.toContain("Zed");
});

// M31-16b's order is the home page's too: the database answers by name.
it("opens on the highest level of the characters whose saves were written at once", async () => {
  tables = {
    characters: [
      who(OLD, "Aaron", 2, "2026-12-23T10:00:05Z"),
      who(LAST, "Zed", 38, "2026-12-23T10:00:00Z"),
    ],
  };
  expect(await home()).toContain(`<a href="/c/${LAST}">Zed</a></h1>`);
});
