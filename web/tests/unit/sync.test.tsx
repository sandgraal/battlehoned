import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { loadSyncData, type SyncClient } from "@/components/sync/data";
import { Devices, Doctor, McpLog, SyncLog } from "@/components/sync/Panels";
import { handleRevoke, type RevokeClient } from "@/components/sync/revoke";
import { doctorFits, doctorView, mcpFits, mcpView, scopeWords, sentWords } from "@/components/sync/views";

import doctorRow from "../../fixtures/reports/doctor.json";

// Constructed rows and stand-in clients: nothing reaches Supabase.

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: "https://db.example",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable",
  NEXT_PUBLIC_SITE_URL: "https://site.example",
};
const ID = "11111111-2222-4333-8444-555555555555";
const HASH = "a".repeat(64);
const DEVICE = { id: ID, created_at: "2026-12-10T10:00:00Z", last_seen_at: null, revoked_at: null };

function reader(tables: Record<string, unknown[] | null>, user = true) {
  const asked: { table: string; columns: string }[] = [];
  const client: SyncClient = {
    auth: { getUser: () => Promise.resolve({ error: user ? null : {} }) },
    from: (table) => ({
      select: (columns) => {
        asked.push({ table, columns });
        const rows = tables[table] ?? null;
        return { order: () => ({ limit: () => Promise.resolve({ data: rows, error: rows ? null : {} }) }) };
      },
    }),
  };
  return { asked, client: () => client };
}

const token = () => Promise.resolve("ACCESSTOKEN123");

describe("loadSyncData", () => {
  it("reads the player's rows without ever asking for a token or its hash", async () => {
    const db = reader({
      devices: [{ ...DEVICE, token_hash: HASH }],
      sync_log: [{ id: 1, device_id: ID, received_at: "2026-12-11T10:00:00Z", scopes: ["reports"], reports: 4 }],
    });
    const data = await loadSyncData({ env: ENV, accessToken: token, client: db.client });
    expect(data.kind).toBe("ok");
    expect(db.asked.map((a) => a.table).sort()).toEqual(["devices", "sync_log"]);
    for (const a of db.asked) expect(a.columns).not.toMatch(/token|hash|\*/);
    expect(JSON.stringify(data)).not.toContain(HASH);
  });

  it("is signed out without a session, and reads nothing", async () => {
    const db = reader({}, false);
    expect(await loadSyncData({ env: ENV, accessToken: () => Promise.resolve(undefined), client: db.client })).toEqual({
      kind: "signed-out",
    });
    expect(await loadSyncData({ env: ENV, accessToken: token, client: db.client })).toEqual({ kind: "signed-out" });
    expect(db.asked).toEqual([]);
  });

  it("says which list could not be read", async () => {
    const db = reader({ devices: null, sync_log: [] });
    const data = await loadSyncData({ env: ENV, accessToken: token, client: db.client });
    expect(data).toMatchObject({ devices: null, log: [] });
    expect(renderToStaticMarkup(<Devices devices={null} canRemove />)).toContain("could not be read");
    expect(renderToStaticMarkup(<SyncLog log={null} devices={null} />)).toContain("could not be read");
  });
});

function remover(deleted: unknown[] | null, user = true) {
  const calls: string[] = [];
  const client: RevokeClient = {
    auth: { getUser: () => Promise.resolve({ error: user ? null : {} }) },
    from: (table) => ({
      delete: () => ({
        eq: (column, value) => ({
          select: (columns) => {
            calls.push(`${table} ${column}=${value} returning ${columns}`);
            return Promise.resolve({ data: deleted, error: deleted ? null : {} });
          },
        }),
      }),
    }),
  };
  return { calls, client: () => client };
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://site.example/sync/revoke", {
    method: "POST",
    headers: { origin: "https://site.example", cookie: "__Host-wl_access=ACCESSTOKEN123", ...headers },
    body: JSON.stringify(body),
  });
}

describe("removing a computer", () => {
  it("deletes that one row as the player", async () => {
    const db = remover([{ id: ID }]);
    const res = await handleRevoke(post({ id: ID }), { env: ENV, client: db.client });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(db.calls).toEqual([`devices id=${ID} returning id`]);
  });

  it("answers not found for a row row-level security hides, and 502 for a failure", async () => {
    expect((await handleRevoke(post({ id: ID }), { env: ENV, client: remover([]).client })).status).toBe(404);
    expect((await handleRevoke(post({ id: ID }), { env: ENV, client: remover(null).client })).status).toBe(502);
  });

  it("refuses another origin, no session, and a bad id, touching nothing", async () => {
    const db = remover([{ id: ID }]);
    const ask = async (r: Request) => (await handleRevoke(r, { env: ENV, client: db.client })).status;
    expect(await ask(post({ id: ID }, { origin: "https://evil.example" }))).toBe(403);
    expect(await ask(post({ id: ID }, { cookie: "" }))).toBe(401);
    expect(await ask(post({ id: "1 or 1=1" }))).toBe(400);
    expect(await ask(post(null))).toBe(400);
    const stale = remover([{ id: ID }], false);
    expect((await handleRevoke(post({ id: ID }), { env: ENV, client: stale.client })).status).toBe(401);
    expect([...db.calls, ...stale.calls]).toEqual([]);
  });

  it("offers no button in the demo", () => {
    expect(renderToStaticMarkup(<Devices devices={[DEVICE]} canRemove={false} />)).not.toContain("<button");
    expect(renderToStaticMarkup(<Devices devices={[DEVICE]} canRemove />)).toContain("Remove the computer added");
  });
});

describe("reports and words", () => {
  it("counts what one send carried", () => {
    const entry = { id: 1, device_id: null, received_at: "", scopes: [], packet_bytes: 0 };
    expect(sentWords({ ...entry, matches: 2, characters: 1, reports: 0, crew: 0 })).toBe("2 matches, 1 character");
    expect(sentWords({ ...entry, matches: 0, characters: 0, reports: 0, crew: 0 })).toBe("Nothing new");
    expect(sentWords({ ...entry, matches: 0, characters: 0, reports: 0, crew: 340 })).toBe("340 crew book items");
    expect(scopeWords(["crew"])).toBe("your crew book");
  });

  it("shows the doctor fixture's setup", () => {
    const body = doctorRow.body as unknown as Record<string, unknown>;
    expect(doctorFits(body)).toBe(true);
    const view = doctorView(body);
    expect(view.version).toBe("0.6.0");
    expect(view.steps.map((s) => s.item)).toEqual(["lab-addon", "Characters", "Combat log"]);
    const loaded = { report: body, synced_at: "2026-12-14T12:00:00Z", unreadable: false };
    expect(renderToStaticMarkup(<Doctor loaded={loaded} />)).toContain("Missing");
  });

  it("shows the mcp log newest first, with control characters made visible", () => {
    const body = {
      path: "<path>",
      total: 2,
      unreadable_lines: 0,
      calls: [
        { time: "2026-12-14T11:00:00+00:00", tool: "install_show", arguments: {}, returned_bytes: 1200, outcome: "ok" },
        { time: "2026-12-14T11:01:00+00:00", tool: "a\u202eb", arguments: { x: 1 }, returned_bytes: 3, outcome: "refused" },
      ],
    };
    expect(mcpFits(body)).toBe(true);
    const view = mcpView(body);
    expect(view.calls.map((c) => c.tool)).toEqual(["a⟨U+202E⟩b", "install_show"]);
    expect(view.calls[0]).toMatchObject({ outcome: "Refused", arguments: '{"x":1}' });
    const loaded = { report: body, synced_at: "2026-12-14T12:00:00Z", unreadable: false };
    const html = renderToStaticMarkup(<McpLog loaded={loaded} />);
    expect(html).toContain("install_show");
    expect(html).not.toContain("&lt;path&gt;");
  });

  it("names the command when a report was never synced", () => {
    const none = { report: null, synced_at: null, unreadable: false };
    expect(renderToStaticMarkup(<McpLog loaded={none} />)).toContain("battlehoned mcp log");
    expect(renderToStaticMarkup(<Doctor loaded={none} />)).toContain("battlehoned doctor");
  });
});
