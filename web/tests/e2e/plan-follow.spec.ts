import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, test } from "@playwright/test";

// A pressed button follows its plan to the end (M30-29). Nobody signs in in
// demo mode, so this spec serves the built app a second time against a
// stand-in for Supabase on this machine (ADR-0012: nothing leaves it). The
// stand-in holds one plan; the test moves its status as the companion would.

const PLAN = "11111111-1111-4111-8111-111111111111";
const USER = "99999999-9999-4999-8999-999999999999";

let database: Server;
let site: ChildProcess;
let origin = "";
let plan: Record<string, unknown> | null = null;

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

/** A port nothing holds, for `next start` to take. */
async function freePort(): Promise<number> {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

test.beforeAll(async () => {
  database = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://stand.in");
    const one = (req.headers.accept ?? "").includes("vnd.pgrst.object");
    const answer = (body: unknown, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const rows = () => (one ? plan : plan ? [plan] : []);
    if (url.pathname === "/auth/v1/user") {
      answer({ id: USER, aud: "authenticated" });
    } else if (url.pathname !== "/rest/v1/plans") {
      answer([]);
    } else if (req.method === "POST") {
      const now = Date.now();
      plan = {
        id: PLAN,
        kind: "snap_create",
        body: {},
        status: "pending",
        created_at: new Date(now).toISOString(),
        decided_at: null,
        expires_at: new Date(now + 86_400_000).toISOString(),
      };
      answer(rows(), 201);
    } else {
      answer(rows());
    }
  });
  const databasePort = await listen(database);
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  site = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], {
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
  });
  await expect
    .poll(async () => (await fetch(`${origin}/api/plans`).catch(() => null))?.status ?? 0, { timeout: 60_000 })
    .toBe(400);
});

test.afterAll(async () => {
  site.kill();
  await new Promise((resolve) => database.close(resolve));
});

test("Back up now goes from pressed to waiting to done", async ({ page, context }) => {
  plan = null;
  await context.addCookies([{ name: "wl_access", value: "stand.in.token", url: origin }]);
  await page.route(
    (url) => url.origin !== origin,
    (route) => route.abort(),
  );
  await page.goto(`${origin}/backups`);
  const box = page.getByTestId("take-backup");
  const button = box.getByTestId("apply-on-pc");
  await button.click();
  await expect(button).toBeDisabled();
  await expect(button).toHaveText("Queued");
  await expect(box.getByTestId("plan-follow")).toHaveAttribute("data-phase", "waiting");
  await expect(box.getByTestId("apply-on-pc-said")).toContainText("Waiting for the app on your computer");

  // A reload shows it still waiting, and follows it too.
  await page.reload();
  const note = page.getByTestId("plan-state").first();
  await expect(note).toHaveAttribute("data-state", "waiting");
  await button.click();
  await expect(box.getByTestId("plan-follow")).toHaveAttribute("data-phase", "waiting");

  // The companion applies it.
  plan = { ...(plan as unknown as Record<string, unknown>), status: "applied", decided_at: new Date().toISOString() };
  await expect(box.getByTestId("plan-follow")).toHaveAttribute("data-phase", "applied", { timeout: 40_000 });
  await expect(box.getByTestId("apply-on-pc-said")).toContainText("Done: applied on your computer.");
  await expect(button).toBeEnabled();
  await expect(button).toHaveText("Back up now");
  // The page's own data was read again.
  await expect(note).toHaveAttribute("data-state", "applied");
});
