/**
 * The crew pages (M27-28). The books are constructed (ADR-0036's exception to
 * the real-fixture rule): `fixtures/crew/` for the demo, and a 500-player book
 * built here.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BookActions, PlayerActions } from "@/components/crew/Actions";
import {
  bookFrom,
  classesIn,
  FORGET_ALL,
  forgetPlan,
  isEnemy,
  isFriend,
  matchesWith,
  noteProblem,
  notePlan,
  PAGE_ROWS,
  pageOf,
  playerHref,
  parseQuery,
  queryString,
  ratePlan,
  readPlayer,
  readPlayers,
  sideCards,
  coin,
  type CrewLoadedRow,
  type CrewRow,
} from "@/components/crew/crew";
import { CrewTable } from "@/components/crew/CrewTable";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { getBook, getPlayer, getPrices, getSpy, type CrewClient } from "@/lib/crew";
import { readPlan } from "@/lib/plans";
import { scopeWords } from "@/lib/syncwords";
import { CrewHead, NothingSynced } from "@/components/crew/CrewHead";

const DEMO = { env: {} };
const ENV = { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" };
const CHAR = "11111111-2222-3333-4444-555555555555";
const BIDI = "\u202e";

/** Constructed: the n-th player of a made-up book. */
function raw(n: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  const name = `Constructed${String(n).padStart(3, "0")}`;
  return {
    key: `${name}-Realm`,
    game_name: `${name}-Realm`,
    first_name: name,
    second_name: "Realm",
    realm: "Realm",
    class_token: ["WARRIOR", "MAGE", "ROGUE"][n % 3],
    level: 30,
    guild: n % 10 === 0 ? "Constructed Guild" : null,
    met: n % 4,
    last: 1_700_000_000 + n,
    rating: n % 50 === 0 ? "good" : null,
    note: n % 25 === 0 ? `note ${n}` : null,
    allied: 0,
    faced: n % 5,
    world_allied: 0,
    world_faced: 0,
    record: null,
    spy: null,
    ...over,
  };
}

/** 500 players in 5 list pages of 100, as `crew list` sends them. */
function book500(): CrewLoadedRow[] {
  return Array.from({ length: 5 }, (_, i) => ({
    character_id: CHAR,
    kind: "crew list",
    subject: String(i + 1),
    synced_at: "2026-12-14T12:00:00Z",
    body: { page: i + 1, pages: 5, total: 500, cut: 0, players: Array.from({ length: 100 }, (_, j) => raw(i * 100 + j)) },
  }));
}

describe("reading a body", () => {
  it("drops what is not a player and keeps the rest as text", () => {
    expect(readPlayer({ first_name: "x" })).toBeNull();
    expect(readPlayer({ key: "" })).toBeNull();
    expect(readPlayer({ key: "k".repeat(257) })).toBeNull();
    expect(readPlayer({ key: "k".repeat(256) })).not.toBeNull();
    expect(readPlayer({ key: "é".repeat(129) })).toBeNull();
    expect(readPlayers({ players: [raw(1), 7, null, { key: 3 }, raw(2)] })).toHaveLength(2);
    expect(readPlayers("nope")).toEqual([]);
    const p = readPlayer(raw(1, { rating: "great", level: "x", note: 4 }));
    expect(p).toMatchObject({ rating: null, level: null, note: null });
  });

  it("takes the newest of the three times as last seen", () => {
    const p = readPlayer(raw(1, { last: 100, pvp_last: 300, spy: { last_seen: 200, sightings: 2 } }));
    expect(p?.last).toBe(300);
  });
});

describe("enemies and friends", () => {
  const p = (over: Record<string, unknown>): CrewRow => {
    const read = readPlayer(raw(1, { faced: 0, met: 0, ...over }));
    if (!read) throw new Error("no player");
    return read;
  };
  it("sorts a player into the sides as wowlab ui does", () => {
    expect(isEnemy(p({ faced: 1 }))).toBe(true);
    expect(isEnemy(p({ spy: { kos: true, sightings: 1 } }))).toBe(true);
    expect(isEnemy(p({ spy: { is_enemy: true, sightings: 1 } }))).toBe(true);
    expect(isEnemy(p({}))).toBe(false);
    expect(isFriend(p({ met: 2 }))).toBe(true);
    expect(isFriend(p({ world_allied: 1 }))).toBe(true);
    expect(isFriend(p({ faced: 3 }))).toBe(false);
    const both = p({ faced: 1, allied: 1 });
    expect(isEnemy(both) && isFriend(both)).toBe(true);
  });

  it("counts both cards and lists five", () => {
    const rows = readPlayers({ players: Array.from({ length: 30 }, (_, i) => raw(i)) });
    const [enemies, friends] = sideCards(rows);
    expect(enemies?.count).toBe(rows.filter(isEnemy).length);
    expect(enemies?.top).toHaveLength(5);
    expect(friends?.count).toBe(rows.filter(isFriend).length);
  });
});

describe("a book of 500 players", () => {
  const book = bookFrom(book500());
  const rows = book?.players ?? [];

  it("reads every page", () => {
    expect(rows).toHaveLength(500);
    expect(book?.missing).toEqual([]);
    expect(book?.total).toBe(500);
  });

  it("pages through all of them, once each", () => {
    const q = parseQuery({ sort: "name" });
    const first = pageOf(rows, q);
    expect(first.pages).toBe(500 / PAGE_ROWS);
    expect(first.rows).toHaveLength(PAGE_ROWS);
    const seen = new Set<string>();
    for (let page = 1; page <= first.pages; page++) {
      for (const r of pageOf(rows, { ...q, page }).rows) seen.add(r.key);
    }
    expect(seen.size).toBe(500);
    // Past the end is the last page.
    expect(pageOf(rows, { ...q, page: 9999 }).page).toBe(first.pages);
    expect(pageOf(rows, q).rows[0]?.name).toBe("Constructed000");
  });

  it("orders newest-seen first by default", () => {
    expect(pageOf(rows, parseQuery({})).rows[0]?.name).toBe("Constructed499");
  });

  it("filters by name, side, rating and class", () => {
    expect(pageOf(rows, parseQuery({ q: "constructed07" })).matching).toBe(10);
    expect(pageOf(rows, parseQuery({ rating: "good" })).matching).toBe(10);
    expect(pageOf(rows, parseQuery({ rating: "noted" })).matching).toBe(20);
    expect(pageOf(rows, parseQuery({ rating: "unrated" })).matching).toBe(490);
    expect(pageOf(rows, parseQuery({ side: "enemies" })).matching).toBe(rows.filter(isEnemy).length);
    expect(pageOf(rows, parseQuery({ cls: "MAGE" })).matching).toBe(167);
    expect(pageOf(rows, parseQuery({ q: "no such player" })).rows).toEqual([]);
    expect(pageOf(rows, parseQuery({ q: "no such player" })).pages).toBe(1);
    expect(classesIn(rows)).toEqual(["MAGE", "ROGUE", "WARRIOR"]);
  });

  it("checks the address and writes it back", () => {
    expect(parseQuery({ sort: "x", side: "y", page: "-3", cls: "mage", q: ["a"] })).toEqual({
      q: "",
      side: "",
      rating: "",
      cls: "",
      sort: "last",
      page: 1,
      book: "",
    });
    const q = parseQuery({ q: " ab ", side: "enemies", page: "3", sort: "name" });
    expect(queryString(q)).toBe("?q=ab&side=enemies&sort=name&page=3");
    expect(queryString(q, { page: 1 })).toBe("?q=ab&side=enemies&sort=name");
    expect(queryString(parseQuery({}))).toBe("");
  });
});

describe("a book that is partly there", () => {
  const rows = book500();
  it("names a page that did not arrive, and keeps an older unchanged one", () => {
    const cut = rows.filter((r) => r.subject !== "3");
    // A sync sends only what changed, so page 4 may be older than page 1.
    const old = cut.map((r) => (r.subject === "4" ? { ...r, synced_at: "2026-12-01T00:00:00Z" } : r));
    expect(bookFrom(old)?.missing).toEqual([3]);
    expect(bookFrom(old)?.players).toHaveLength(400);
  });
  it("never reads a page past the first page's count", () => {
    const longer = [...rows, { ...(rows[0] as CrewLoadedRow), subject: "6", body: { players: [raw(900)] } }];
    expect(bookFrom(longer)?.players).toHaveLength(500);
  });
  it("is nothing without a first page, and follows the newest first page's character", () => {
    expect(bookFrom(rows.filter((r) => r.subject !== "1"))).toBeNull();
    const other = rows.map((r) => ({ ...r, character_id: "other", synced_at: "2026-12-10T00:00:00Z", body: { ...r.body, total: 1 } }));
    expect(bookFrom([...other, ...rows])?.total).toBe(500);
  });
});

describe("hostile text", () => {
  const hostile = readPlayers({
    players: [raw(1, { first_name: `Evil${BIDI}Name`, key: `Evil${BIDI}Name-Realm`, note: `<img src=x onerror=alert(1)>${BIDI}`, guild: "<b>g</b>" })],
  });
  it("is shown as text with the unsafe character made visible", () => {
    const html = renderToStaticMarkup(<CrewTable rows={hostile} />);
    expect(html).not.toContain(BIDI);
    expect(html).toContain("⟨U+202E⟩");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x");
    expect(html).not.toContain("<b>g");
  });
  it("is not carried into a plan", () => {
    expect(ratePlan(`a${BIDI}-b`, "good")).toBeNull();
    expect(notePlan("A-B", `x${BIDI}`)).toBeNull();
  });
});

describe("the plans", () => {
  it("builds each body as syncplan takes it, and the queue route reads it", () => {
    const made = [
      ["crew_rate", ratePlan("A-B", "bad")?.body],
      ["crew_rate", ratePlan("A-B", null)?.body],
      ["crew_note", notePlan("A-B", "good tank")?.body],
      ["crew_note", notePlan("A-B", null)?.body],
      ["crew_forget", forgetPlan("A-B")?.body],
    ] as const;
    expect(made.map(([, b]) => b)).toEqual([
      { player: "A-B", rating: "bad" },
      { player: "A-B", rating: null },
      { player: "A-B", text: "good tank" },
      { player: "A-B", text: null },
      { player: "A-B", all: false },
    ]);
    for (const [kind, body] of made) expect(readPlan({ kind, body })).not.toBeNull();
    expect(readPlan({ kind: "crew_forget", body: FORGET_ALL.body })).not.toBeNull();
    expect(FORGET_ALL.body).toEqual({ player: null, all: true });
    expect(ratePlan("A-B", "good")?.words).toEqual(["uv", "run", "wowlab", "crew", "rate", "--", "A-B", "good"]);
    expect(ratePlan("A-B", null)?.words.at(-1)).toBe("none");
    // A name or a note that starts with a dash is never read as an option.
    expect(notePlan("-A-B", "--yes")?.words).toEqual(["uv", "run", "wowlab", "crew", "note", "--", "-A-B", "--yes"]);
    expect(forgetPlan("--all-B")?.words).toEqual(["uv", "run", "wowlab", "crew", "forget", "--", "--all-B"]);
  });

  it("refuses what syncplan would", () => {
    expect(ratePlan("", "good")).toBeNull();
    expect(ratePlan("k".repeat(257), "good")).toBeNull();
    expect(forgetPlan("é".repeat(128))).not.toBeNull();
    expect(forgetPlan("é".repeat(129))).toBeNull();
    expect(noteProblem("a|b")).toMatch(/\|/);
    expect(noteProblem("x".repeat(2000))).toBeNull();
    expect(noteProblem("x".repeat(2001))).toMatch(/2000 bytes/);
    expect(noteProblem("é".repeat(1000))).toBeNull();
    expect(noteProblem("é".repeat(1001))).toMatch(/2000 bytes/);
    expect(noteProblem("tab\there")).not.toBeNull();
    expect(noteProblem("fine")).toBeNull();
    expect(notePlan("A-B", "a|b")).toBeNull();
    expect(notePlan("A-B", "")).toBeNull();
  });
});

describe("the buttons", () => {
  const on = { kind: "on" } as const;
  const render = (node: React.ReactNode) => renderToStaticMarkup(<PlanSetupProvider setup={on}>{node}</PlanSetupProvider>);

  it("says which plans change the game folder and which do not", () => {
    const html = render(<BookActions />);
    expect(html).toMatch(/Changes only wowlab&#x27;s own data folder/);
    expect(html).toMatch(/your game folder/);
    expect(html).toContain("takes them out again");
    expect(html).not.toMatch(/asks first|confirm|say yes/i);
    expect(html).toContain("Sync the crew database");
    expect(html).toContain("Send the records to the game");
    // Forget every player waits for a tick box.
    expect(html).not.toContain("Forget every player</button>");
  });

  it("offers rate, note and forget for a player, and takes a rating away only when there is one", () => {
    const none = render(<PlayerActions keyName="A-B" rating={null} note={null} />);
    expect(none).toContain("Rate good");
    expect(none).toContain("Rate bad");
    expect(none).toContain("Forget this player");
    expect(none).toContain("only the crew database is changed, and that cannot be undone");
    expect(none).not.toMatch(/asks first|confirm|say yes/i);
    expect(none).not.toContain("Take the rating away");
    expect(none).not.toContain("Take the note away");
    const rated = render(<PlayerActions keyName="A-B" rating="good" note="x" />);
    expect(rated).toContain("Take the rating away");
    expect(rated).toContain("Take the note away");
  });

  it("shows no queue button when signed out, only the command", () => {
    const html = renderToStaticMarkup(
      <PlanSetupProvider setup={{ kind: "off" }}>
        <PlayerActions keyName="A-B" rating={null} note={null} />
      </PlanSetupProvider>,
    );
    expect(html).not.toContain('data-testid="apply-on-pc"');
    expect(html).toContain("crew");
  });
});

describe("matches and prices", () => {
  it("lists the matches that hold the player, with their side", () => {
    const body = {
      matches: [
        { at: 1, map: "A", kind: "bg", won: true, team: ["P-R"], foes: ["Q-R"] },
        { at: 3, map: "B", kind: "bg", won: false, team: ["Q-R"], foes: ["P-R"] },
        { at: 2, map: "C", kind: "bg", won: null, team: [], foes: [] },
      ],
    };
    expect(matchesWith(body, "P-R").map((m) => [m.at, m.side])).toEqual([[3, "foes"], [1, "team"]]);
  });
  it("writes copper as coins", () => {
    expect(coin(12345)).toBe("1g 23s 45c");
    expect(coin(0)).toBe("0c");
    expect(coin(null)).toBe("no price");
  });
});

// ─── the loader ──────────────────────────────────────────────────────────────

type Tables = Record<string, Record<string, unknown>[]>;

function client(tables: Tables, log: string[]): CrewClient {
  const query = (rows: Record<string, unknown>[]): ReturnType<ReturnType<CrewClient["from"]>["select"]> => ({
    eq: (column, value) => {
      log.push(`eq ${column}=${value}`);
      return query(rows.filter((r) => r[column] === value));
    },
    in: (column, values) => {
      log.push(`in ${column}=${values.join(",")}`);
      return query(rows.filter((r) => values.includes(r[column] as string)));
    },
    then: (done, failed) => Promise.resolve({ data: rows, error: null }).then(done, failed),
  });
  return {
    auth: { getUser: () => Promise.resolve({ error: null }) },
    from: (table: string) => {
      log.push(`from ${table}`);
      return { select: () => query(tables[table] ?? []) };
    },
  };
}

const deps = (db: CrewClient, token = "aaaaaaaa.bbbb.cccc") => ({ env: ENV, accessToken: () => Promise.resolve(token), client: () => db });

describe("the loader", () => {
  const rows = book500().map((r) => ({ ...r })) as unknown as Record<string, unknown>[];

  it("asks crew_reports as the player: page 1, then the other pages of that character", async () => {
    const log: string[] = [];
    const got = await getBook(deps(client({ crew_reports: rows }, log)));
    expect(got.kind).toBe("ok");
    if (got.kind !== "ok") return;
    expect(got.value?.players).toHaveLength(500);
    expect(new Set(log.filter((l) => l.startsWith("from")))).toEqual(new Set(["from crew_reports", "from characters"]));
    expect(log).toContain("eq subject=1");
    expect(log).toContain(`eq character_id=${CHAR}`);
    expect(log).toContain("in subject=2,3,4,5");
  });

  it("reads only the character whose first page is newest", async () => {
    const old = { character_id: "old", kind: "crew show", subject: "Constructed007-Realm", synced_at: "2026-12-30T00:00:00Z", body: { player: raw(7), fights: [], fights_cut: 0 } };
    const log: string[] = [];
    const got = await getPlayer("Constructed007-Realm", deps(client({ crew_reports: [...rows, old] }, log)));
    expect(got.kind === "ok" && got.value.show).toBeNull();
  });

  it("names whose book is shown, and shows another of the player's own when asked", async () => {
    const other = "99999999-2222-3333-4444-555555555555";
    const tables = {
      crew_reports: [
        ...rows,
        { character_id: other, kind: "crew list", subject: "1", synced_at: "2026-12-01T00:00:00Z", body: { page: 1, pages: 1, total: 1, cut: 0, players: [raw(999)] } },
      ],
      characters: [
        { id: CHAR, name: "Main", realm: "Realm" },
        { id: other, name: "Alt", realm: "Realm" },
      ],
    };
    const by = await getBook(deps(client(tables, [])));
    expect(by.kind === "ok" && by.owners.shown?.name).toBe("Main");
    expect(by.kind === "ok" && by.owners.all.map((o) => o.name)).toEqual(["Main", "Alt"]);
    const alt = await getBook(deps(client(tables, [])), other);
    expect(alt.kind === "ok" && alt.owners.shown?.name).toBe("Alt");
    expect(alt.kind === "ok" && alt.value?.players.map((p) => p.name)).toEqual(["Constructed999"]);
    if (by.kind !== "ok") throw new Error("signed out");
    const head = renderToStaticMarkup(<CrewHead title="Crew" owners={by.owners} />);
    expect(head).toContain("--flavor");
    expect(head).toContain("--account");
    // An id that is not one of theirs falls back to the newest.
    const none = await getBook(deps(client(tables, [])), "00000000-0000-0000-0000-000000000000");
    expect(none.kind === "ok" && none.owners.shown?.name).toBe("Main");
    expect(parseQuery({ book: other }).book).toBe(other);
    expect(parseQuery({ book: "../x" }).book).toBe("");
    expect(queryString(parseQuery({ book: other, page: "2" }))).toBe(`?book=${other}&page=2`);
    expect(playerHref("A-B", other)).toBe(`/crew/player/A-B?book=${other}`);
  });

  it("is signed out without a session, and reads nothing", async () => {
    const log: string[] = [];
    expect(await getBook({ ...deps(client({}, log)), accessToken: () => Promise.resolve(undefined) })).toEqual({ kind: "signed-out" });
    expect(await getPrices({ ...deps(client({}, log)), accessToken: () => Promise.resolve("bad token") })).toEqual({ kind: "signed-out" });
    expect(log).toEqual([]);
  });

  it("is empty, not an error, when nothing is synced", async () => {
    expect(await getBook(deps(client({ crew_reports: [] }, [])))).toMatchObject({ kind: "ok", value: null, owners: { shown: null, all: [] } });
    expect(await getSpy(deps(client({ crew_reports: [] }, [])))).toMatchObject({ kind: "ok", value: null, owners: { shown: null, all: [] } });
  });

  it("falls back to the list's row for a player with no crew show", async () => {
    const got = await getPlayer("Constructed007-Realm", deps(client({ crew_reports: rows }, [])));
    expect(got.kind === "ok" && got.value.player?.name).toBe("Constructed007");
    expect(got.kind === "ok" && got.value.show).toBeNull();
  });
});

describe("the demo", () => {
  it("reads the constructed fixtures", async () => {
    const book = await getBook(DEMO);
    expect(book.kind === "ok" && book.value?.players).toHaveLength(60);
    expect(book.kind === "ok" && book.value?.missing).toEqual([]);
    const prices = await getPrices(DEMO);
    expect(prices.kind === "ok" && prices.value?.rows[0]?.item).toBe("Linen Cloth");
    const spy = await getSpy(DEMO);
    expect(spy.kind === "ok" && spy.value?.players[0]?.kos).toBe(true);
  });

  it("has a player with fights and matches, and one that is not there", async () => {
    const p = await getPlayer("Demoplayer00-DemoRealm", DEMO);
    expect(p.kind === "ok" && p.value.show?.fights).toHaveLength(3);
    expect(p.kind === "ok" && p.value.matches).toHaveLength(2);
    const none = await getPlayer("Nobody-Nowhere", DEMO);
    expect(none.kind === "ok" && none.value.player).toBeNull();
  });

  it("is marked constructed", () => {
    const f = readFileSync(path.join(process.cwd(), "fixtures", "crew", "crew-list-1.json"), "utf8");
    expect(f).toContain('"_constructed": true');
  });
});

describe("nothing synced", () => {
  it("says the crew scope and the send, in the site's common words", () => {
    expect(scopeWords("crew", null)).toEqual(["uv", "run", "wowlab", "sync", "scopes", "--character", "NAME", "--on", "crew"]);
    const html = renderToStaticMarkup(<NothingSynced what="the crew book" />);
    expect(html).toContain('data-scope="crew"');
    expect(html).toContain("--on crew");
  });
});
