import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, type BrowserContext, type Page } from "@playwright/test";

import { STANDIN_USER, type AuthStandIn } from "../authstandin";

// The built app served a second time against a stand-in for Supabase on this
// machine (ADR-0012: nothing leaves it), for what needs a signed-in player:
// nobody signs in in demo mode. A spec says what each table answers.

const USER = STANDIN_USER;

/** The rows a table answers this request with. */
export type Tables = (table: string, method: string) => Record<string, unknown>[];

export interface StandIn {
  origin: string;
  /** The stand-in's own address. */
  database: string;
  close: () => Promise<void>;
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function shut(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => {
      resolve();
    });
  });
}

/**
 * With `auth`, sessions are its own (M31-18); without, any token is the
 * player's. `beside` is a site already started: this one shares its database.
 */
export async function startStandIn(tables: Tables, auth?: AuthStandIn, beside?: StandIn): Promise<StandIn> {
  const database = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://stand.in");
    if (auth && url.pathname.startsWith("/auth/v1/")) {
      let sent = "";
      req.on("data", (chunk: Buffer) => (sent += chunk.toString()));
      req.on("end", () => {
        const bearer = (req.headers.authorization ?? "").replace(/^Bearer /, "");
        const reply = auth.answer(url.pathname.replace("/auth/v1/", ""), bearer, sent);
        if (reply === null) return;
        res.writeHead(reply.status, { "content-type": "application/json" });
        res.end(reply.status === 204 ? undefined : JSON.stringify(reply.body));
      });
      return;
    }
    const one = (req.headers.accept ?? "").includes("vnd.pgrst.object");
    let body: unknown = { id: USER, aud: "authenticated" };
    if (url.pathname !== "/auth/v1/user") {
      const rows = tables(url.pathname.replace("/rest/v1/", ""), req.method ?? "GET");
      body = one ? (rows[0] ?? null) : rows;
    }
    res.writeHead(req.method === "POST" ? 201 : 200, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  });
  const databaseUrl = beside?.database ?? `http://127.0.0.1:${await listen(database)}`;
  if (auth) auth.url = databaseUrl;
  // A port nothing holds, for `next start` to take.
  const probe = createServer();
  const port = await listen(probe);
  await shut(probe);
  const origin = `http://127.0.0.1:${port}`;
  const site: ChildProcess = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      env: {
        ...process.env,
        NEXT_PUBLIC_SITE_URL: origin,
        NEXT_PUBLIC_SUPABASE_URL: databaseUrl,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_stand_in",
        // Signing out goes through it; the stand-in is all it can reach.
        SUPABASE_SERVICE_ROLE_KEY: auth ? "constructed-service-key" : "",
        BLIZZARD_CLIENT_ID: "none",
        BLIZZARD_CLIENT_SECRET: "none",
      },
      stdio: "ignore",
    },
  );
  await expect
    .poll(async () => (await fetch(`${origin}/api/plans`).catch(() => null))?.status ?? 0, { timeout: 60_000 })
    .toBe(400);
  return {
    origin,
    database: databaseUrl,
    close: async () => {
      site.kill();
      database.closeAllConnections();
      if (database.listening) await shut(database);
    },
  };
}

/** A page that streams is whole: React holds each part hidden, beside what stands in for it, until it puts it in place. */
export async function placed(page: Page): Promise<void> {
  await expect(page.locator('div[hidden][id^="S:"]')).toHaveCount(0);
}

/** A signed-in visitor of the stand-in, with everything off this machine refused. */
export async function signIn(page: Page, context: BrowserContext, origin: string): Promise<void> {
  await context.addCookies([{ name: "wl_access", value: "stand.in.token", url: origin }]);
  await page.route(
    (url) => url.origin !== origin,
    (route) => route.abort(),
  );
}
