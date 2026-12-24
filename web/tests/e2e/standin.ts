import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, type BrowserContext, type Page } from "@playwright/test";

// The built app served a second time against a stand-in for Supabase on this
// machine (ADR-0012: nothing leaves it), for what needs a signed-in player:
// nobody signs in in demo mode. A spec says what each table answers.

const USER = "99999999-9999-4999-8999-999999999999";

/** The rows a table answers this request with. */
export type Tables = (table: string, method: string) => Record<string, unknown>[];

export interface StandIn {
  origin: string;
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

export async function startStandIn(tables: Tables): Promise<StandIn> {
  const database = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://stand.in");
    const one = (req.headers.accept ?? "").includes("vnd.pgrst.object");
    let body: unknown = { id: USER, aud: "authenticated" };
    if (url.pathname !== "/auth/v1/user") {
      const rows = tables(url.pathname.replace("/rest/v1/", ""), req.method ?? "GET");
      body = one ? (rows[0] ?? null) : rows;
    }
    res.writeHead(req.method === "POST" ? 201 : 200, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  });
  const databasePort = await listen(database);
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
        NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${databasePort}`,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_stand_in",
        SUPABASE_SERVICE_ROLE_KEY: "",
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
    close: async () => {
      site.kill();
      database.closeAllConnections();
      await shut(database);
    },
  };
}

/** A signed-in visitor of the stand-in, with everything off this machine refused. */
export async function signIn(page: Page, context: BrowserContext, origin: string): Promise<void> {
  await context.addCookies([{ name: "wl_access", value: "stand.in.token", url: origin }]);
  await page.route(
    (url) => url.origin !== origin,
    (route) => route.abort(),
  );
}
