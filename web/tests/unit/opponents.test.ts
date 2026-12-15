/**
 * The opponent book (M27-07): its totals against `char pvp`, who may read it,
 * and that no opponent name can reach anything public.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { demoSource, demoSummaries } from "@/lib/data";
import { buildBook, getOpponentBook, MATCH_COLUMNS, metFromRows, PAGE_ROWS, type BookDeps } from "@/lib/opponents";
import { shareCard } from "@/lib/sharecard";

import demoPvp from "../../fixtures/opponents/char-pvp.json";

const DEMO = { env: {} };
const DEMO_ID = "sandgraal-rizzen";
const ID = "11111111-2222-3333-4444-555555555555";
const ENV = { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" };

const sum = <T>(rows: T[], of: (r: T) => number): number => rows.reduce((n, r) => n + of(r), 0);

async function demoBook() {
  const got = await getOpponentBook(DEMO_ID, DEMO);
  if (got.kind !== "ok" || !got.pvp) throw new Error("no demo book");
  return { book: got.book, pvp: got.pvp };
}

describe("totals match char pvp on the fixture", () => {
  it("adds up to the report's own figures", async () => {
    const { book, pvp } = await demoBook();
    expect(pvp).toEqual(demoPvp.body);
    expect(sum(book.entries, (e) => e.openWorld.kills)).toBe(pvp.world_kills);
    expect(sum(book.entries, (e) => e.openWorld.deaths)).toBe(pvp.world_deaths);
    expect(sum(book.entries, (e) => e.battleground.kills)).toBe(pvp.battleground_kills);
    expect(sum(book.entries, (e) => e.battleground.deaths)).toBe(pvp.battleground_deaths);
    expect(book.matches).toBe(pvp.matches.find((t) => t.kind === "bg")?.played);
  });

  it("splits the same figures by class and by battleground", async () => {
    const { book } = await demoBook();
    const kills = sum(book.entries, (e) => e.total.kills);
    const deaths = sum(book.entries, (e) => e.total.deaths);
    for (const rows of [book.byClass, book.byPlace] as { kills: number; deaths: number }[][]) {
      expect(sum(rows, (r) => r.kills)).toBe(kills);
      expect(sum(rows, (r) => r.deaths)).toBe(deaths);
    }
    expect(sum(book.byClass, (r) => r.opponents)).toBe(book.entries.length);
    expect(book.byPlace.map((p) => p.map)).toEqual(["Warsong Gulch", "Arathi Basin", "Open world"]);
  });

  it("merges one opponent's battlegrounds and open-world fights, and dates the last meeting", async () => {
    const { book } = await demoBook();
    const grim = book.entries.find((e) => e.name === "Grimfang-DemoRealm");
    expect(grim?.classToken).toBe("WARRIOR");
    expect(grim?.openWorld).toEqual({ kills: 1, deaths: 0 });
    expect(grim?.total.kills).toBe((grim?.battleground.kills ?? 0) + 1);
    // The Ashenvale fight is newer than every final match.
    expect(grim?.lastMet).toEqual({ at: "2026-12-13T22:11:30.000Z", where: "Ashenvale" });
    // Met only in the open world: no class is known.
    expect(book.entries.find((e) => e.name === "Sallowby-DemoRealm")?.classToken).toBeNull();
  });

  it("leaves a provisional match out, and survives rows that are not the shape", () => {
    const provisional = demoSummaries().find((m) => m.status === "provisional");
    expect(provisional).toBeDefined();
    const met = metFromRows([
      null,
      { map_name: 4 },
      { map_name: "A", started_at: "never" },
      {
        map_name: "Warsong Gulch",
        started_at: "2026-12-01T00:00:00Z",
        match_opponents: [null, { name: "" }, { name: "X-Y", class_name: "NOPE", wins: -1, losses: "2" }],
      },
    ]);
    expect(met).toEqual([
      {
        map: "Warsong Gulch",
        started_at: "2026-12-01T00:00:00Z",
        opponents: [{ name: "X-Y", classToken: null, wins: 0, losses: 0 }],
      },
    ]);
    const book = buildBook(met, { fights: [null, { at: "x" }, { end: 1e30 }] } as never);
    expect(book.entries.map((e) => e.name)).toEqual(["X-Y"]);
  });
});

// ─── who may read it ────────────────────────────────────────────────────────

interface Asked {
  table: string;
  steps: string[];
}

function client(tables: Record<string, Record<string, unknown>[]>, asked: Asked[]): NonNullable<BookDeps["client"]> {
  return () => {
    const query = (rows: Record<string, unknown>[], steps: string[]): unknown => {
      let from = 0;
      let to = rows.length;
      const q = {
        eq: (column: string, value: string) => {
          steps.push(`eq ${column}=${value}`);
          return query(
            rows.filter((r) => r[column] === value),
            steps,
          );
        },
        in: (column: string, values: readonly string[]) =>
          query(
            rows.filter((r) => values.includes(r[column] as string)),
            steps,
          ),
        order: () => q,
        range: (a: number, b: number) => {
          from = a;
          to = b + 1;
          steps.push(`range ${a}-${b}`);
          return q;
        },
        then: (done: (v: unknown) => unknown, failed: (e: unknown) => unknown) =>
          Promise.resolve({ data: rows.slice(from, to), error: null }).then(done, failed),
      };
      return q;
    };
    return {
      auth: { getUser: () => Promise.resolve({ error: null }) },
      from: (table: string) => ({
        select: (columns: string) => {
          const steps = [`select ${columns}`];
          asked.push({ table, steps });
          return query(tables[table] ?? [], steps);
        },
      }),
    } as never;
  };
}

const match = (i: number) => ({
  id: String(i),
  character_id: ID,
  status: "final",
  map_name: "Warsong Gulch",
  started_at: "2026-12-01T00:00:00Z",
  match_opponents: [{ name: "X-Y", class_name: "MAGE", wins: 1, losses: 0 }],
});

const signedIn = (db: NonNullable<BookDeps["client"]>): BookDeps => ({
  env: ENV,
  accessToken: () => Promise.resolve("aaaaaaaa.bbbb.cccc"),
  client: db,
});

describe("with a database", () => {
  it("reads nothing without a session", async () => {
    const asked: Asked[] = [];
    const got = await getOpponentBook(ID, {
      env: ENV,
      accessToken: () => Promise.resolve(undefined),
      client: client({ characters: [{ id: ID }], matches: [match(1)] }, asked),
    });
    expect(got).toEqual({ kind: "signed-out" });
    expect(asked).toEqual([]);
  });

  it("asks for no match of a character row-level security does not return", async () => {
    const asked: Asked[] = [];
    const got = await getOpponentBook(ID, signedIn(client({ matches: [match(1)] }, asked)));
    expect(got).toEqual({ kind: "not-found" });
    expect(asked.map((a) => a.table)).toEqual(["characters"]);
  });

  it("reads this character's final matches, page by page, as the player", async () => {
    const asked: Asked[] = [];
    const rows = Array.from({ length: PAGE_ROWS + 2 }, (_, i) => match(i));
    const got = await getOpponentBook(
      ID,
      signedIn(client({ characters: [{ id: ID }], matches: [...rows, { ...match(0), status: "provisional" }] }, asked)),
    );
    expect(got.kind).toBe("ok");
    if (got.kind !== "ok") return;
    expect(got.book.entries[0]?.total.kills).toBe(PAGE_ROWS + 2);
    expect(got.pvp).toBeNull();
    const pages = asked.filter((a) => a.table === "matches");
    expect(pages).toHaveLength(2);
    expect(pages[0]?.steps).toEqual([
      `select ${MATCH_COLUMNS}`,
      `eq character_id=${ID}`,
      "eq status=final",
      `range 0-${PAGE_ROWS - 1}`,
    ]);
  });

  it("never names the service key", () => {
    expect(readFileSync("src/lib/opponents.ts", "utf8")).not.toMatch(/SERVICE_ROLE|playerStore/);
  });
});

// ─── nothing public ─────────────────────────────────────────────────────────

const SRC = path.join(process.cwd(), "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : [];
  });
}

/** Every file of ours that `entry` imports, itself included. */
function reaches(entry: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  if (!/\.tsx?$/.test(entry)) return seen;
  for (const [, spec = ""] of readFileSync(entry, "utf8").matchAll(/(?:from\s+|import\s*\(?\s*)"((?:@\/|\.)[^"]+)"/g)) {
    const base = spec.startsWith("@/") ? path.join(SRC, spec.slice(2)) : path.resolve(path.dirname(entry), spec);
    const found = ["", ".ts", ".tsx"].map((e) => base + e).find((p) => existsSync(p) && statSync(p).isFile());
    if (found) reaches(found, seen);
  }
  return seen;
}

const names = (): string[] => [
  ...new Set(
    demoSummaries().flatMap((m) => [...m.opponents.map((o) => o.name), ...m.killed_by.map((d) => d.killer_name)]),
  ),
  "Sallowby",
];

describe("no opponent name reaches anything public", () => {
  it("is imported by the opponents page alone", () => {
    const own = /[\\/](lib[\\/]opponents\.ts|components[\\/]opponents[\\/])/;
    const pages = files(path.join(SRC, "app")).filter((entry) => [...reaches(entry)].some((f) => own.test(f)));
    expect(pages.map((p) => path.relative(SRC, p).split(path.sep).join("/"))).toEqual(["app/c/[id]/opponents/page.tsx"]);
    // The walk does follow imports: the page reaches the book.
    expect([...reaches(pages[0] ?? "")].some((f) => f.endsWith("opponents.ts"))).toBe(true);
  });

  it("keeps the opponent table out of every API route, public page and card", () => {
    const open = [...files(path.join(SRC, "app", "api")), ...files(path.join(SRC, "app", "r"))];
    expect(open.some((f) => f.endsWith("opengraph-image.tsx"))).toBe(true);
    for (const entry of open) {
      for (const f of reaches(entry)) {
        expect(readFileSync(f, "utf8"), `${entry} reaches ${f}`).not.toMatch(/from\("match_opponents"\)|MATCH_COLUMNS/);
      }
    }
  });

  it("puts no name in a public recap or the share card's data", async () => {
    for (const m of demoSummaries()) {
      const recap = await demoSource().getPublicRecap(m.match_id);
      expect(recap).not.toBeNull();
      if (!recap) continue;
      const shown = JSON.stringify([recap, shareCard(recap)]);
      for (const name of names()) expect(shown).not.toContain(name);
    }
  });
});
