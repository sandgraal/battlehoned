// Probe from review of m31/17-home-is-yours; reproduces the signed-in home page
// saying "No gear has been sent for this character yet." when the gear WAS sent
// but cannot be read (a body of a shape the page does not know), where the
// character page says "This report could not be read". Every row is constructed.
//   npx vitest run --config tests/review/vitest.config.ts
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import twink from "../../fixtures/character/level-30/char-twink.json";

vi.mock("server-only", () => ({}));

const USER = "aaaaaaaa-0000-0000-0000-000000000001";
const LAST = "00000002-0000-4000-8000-000000000000";
let reports: Record<string, unknown>[] = [];

function query(table: string): object {
  const where: [string, string[]][] = [];
  const rows = (): Record<string, unknown>[] =>
    table === "characters"
      ? [{ id: LAST, player_id: USER, name: "Zed", realm: "Testrealm", region: "us", class_name: "WARLOCK", level: 30, snapshot_at: "2026-12-23T10:00:00Z" }]
      : table === "reports"
        ? reports
        : [];
  const q = {
    eq: (c: string, v: string) => (where.push([c, [v]]), q),
    in: (c: string, v: string[]) => (where.push([c, v]), q),
    order: () => q,
    range: () => q,
    then: (done: (v: unknown) => unknown) =>
      Promise.resolve({
        data: rows().filter((r) => where.every(([c, v]) => !(c in r) || v.includes(r[c] as string))),
        error: null,
      }).then(done),
  };
  return q;
}

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: { getUser: () => Promise.resolve({ data: { user: { id: USER } }, error: null }) },
    from: (table: string) => ({ select: () => query(table) }),
  }),
}));
vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: (n: string) => (n === "__Host-wl_access" ? { value: "probe.token.value" } : undefined) }),
  headers: () => Promise.resolve(new Headers()),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: () => undefined, refresh: () => undefined }) }));

const SignedInHome = (await import("@/app/home-signed-in/page")).default;

async function home(): Promise<string> {
  const stream = await renderToReadableStream(await SignedInHome({ searchParams: Promise.resolve({}) }));
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

const row = (kind: string, body: unknown) => ({ character_id: LAST, kind, body, synced_at: "2026-12-14T12:00:00Z" });

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_constructed");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("no request leaves the test")));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the character at the top of the signed-in home page", () => {
  it("positive control: with no gear row, says none has been sent", async () => {
    reports = [row("char twink", twink.body)];
    expect(await home()).toContain("No gear has been sent for this character yet.");
  });

  it("does not say no gear was sent when a gear row was sent and cannot be read", async () => {
    reports = [row("char gear", { constructed: "a shape the page does not know" }), row("char twink", twink.body)];
    const out = await home();
    expect(out).not.toContain("No gear has been sent for this character yet.");
  });
});
