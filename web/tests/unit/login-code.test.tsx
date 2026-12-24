import type { SupabaseClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LoginCode, SetupSteps } from "@/components/account/LoginCode";
import { createInvite, type Invite } from "@/lib/account";
import { handleLoginCode } from "@/lib/authRoutes";
import { companionSite } from "@/lib/companion";
import { ACCESS_COOKIE } from "@/lib/sessioncookies";
import { setupLine } from "@/lib/setupline";

// Constructed values and stand-ins: nothing reaches Supabase.

const CODE = `wli_${"0a".repeat(32)}`;
// Built, so no line looks like a real key to the secret scan.
const KEY = `sb_publishable_${"c".repeat(12)}`;
const CONFIG = { url: "https://abcdefgh.supabase.co", publishableKey: KEY };
const ENV = {
  NEXT_PUBLIC_SITE_URL: "https://site.example",
  NEXT_PUBLIC_SUPABASE_URL: CONFIG.url,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY,
};
const MINE = { origin: "https://site.example", cookie: `__Host-${ACCESS_COOKIE}=ACCESSTOKEN123` };

const post = (headers: Record<string, string>) =>
  new Request("https://site.example/api/account/login-code", { method: "POST", headers });

function rpc(answer: { data?: unknown; error?: { code: string } | null; status?: number }) {
  const asked: { fn: string; token: string }[] = [];
  const make = (_: unknown, token: string) =>
    ({
      rpc: (fn: string) => {
        asked.push({ fn, token });
        return Promise.resolve({ data: null, error: null, status: 200, ...answer });
      },
    }) as unknown as SupabaseClient;
  return { asked, make };
}

describe("createInvite", () => {
  it("calls create_invite as the player and returns the code", async () => {
    const db = rpc({ data: CODE });
    expect(await createInvite(CONFIG, "ACCESSTOKEN123", db.make)).toEqual({ kind: "code", code: CODE });
    expect(db.asked).toEqual([{ fn: "create_invite", token: "ACCESSTOKEN123" }]);
  });

  it("tells the limit, an ended session and a failure apart", async () => {
    const of = async (answer: Parameters<typeof rpc>[0]) =>
      (await createInvite(CONFIG, "ACCESSTOKEN123", rpc(answer).make)).kind;
    expect(await of({ error: { code: "54000" }, status: 413 })).toBe("too-many");
    expect(await of({ error: { code: "28000" }, status: 403 })).toBe("signed-out");
    expect(await of({ error: { code: "PGRST303" }, status: 401 })).toBe("signed-out");
    expect(await of({ error: { code: "XX000" }, status: 500 })).toBe("failed");
    expect(await of({ data: "something else" })).toBe("failed");
  });

  it("asks nothing without a token", async () => {
    const db = rpc({ data: CODE });
    expect(await createInvite(CONFIG, undefined, db.make)).toEqual({ kind: "signed-out" });
    expect(db.asked).toEqual([]);
  });
});

describe("POST /api/account/login-code", () => {
  const giving = (made: Invite) => {
    const tokens: (string | undefined)[] = [];
    const logged: string[] = [];
    const deps = {
      env: ENV,
      log: (line: string) => logged.push(line),
      invite: (_: unknown, token: string | undefined) => {
        tokens.push(token);
        return Promise.resolve(made);
      },
    };
    return { tokens, logged, deps };
  };

  it("answers the code in the body only, no-store, and logs nothing", async () => {
    const g = giving({ kind: "code", code: CODE });
    const res = await handleLoginCode(post(MINE), g.deps);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await res.json()).toEqual({ code: CODE });
    expect(g.tokens).toEqual(["ACCESSTOKEN123"]);
    expect(g.logged).toEqual([]);
  });

  it("refuses any other origin, and none, before asking", async () => {
    const g = giving({ kind: "code", code: CODE });
    for (const origin of ["https://evil.example", "https://site.example.evil.example", undefined]) {
      const headers: Record<string, string> = { cookie: MINE.cookie };
      if (origin) headers.origin = origin;
      expect((await handleLoginCode(post(headers), g.deps)).status).toBe(403);
    }
    expect(g.tokens).toEqual([]);
  });

  it("maps the limit, an ended session and a failure to fixed words", async () => {
    for (const [made, status, error] of [
      [{ kind: "too-many" }, 429, "too-many"],
      [{ kind: "signed-out" }, 401, "signed-out"],
      [{ kind: "failed", status: 500, code: "XX000" }, 502, "unavailable"],
    ] as const) {
      const res = await handleLoginCode(post(MINE), giving(made).deps);
      expect(res.status).toBe(status);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(await res.json()).toEqual({ error });
    }
  });

  it("logs a failure's status and code, never free text", async () => {
    const good = giving({ kind: "failed", status: 500, code: "XX000" });
    await handleLoginCode(post(MINE), good.deps);
    expect(good.logged).toEqual(["login code: step=create_invite status=500 code=XX000"]);
    const odd = giving({ kind: "failed", code: `no such row ${CODE}\nforged` });
    await handleLoginCode(post(MINE), odd.deps);
    expect(odd.logged).toEqual(["login code: step=create_invite status=none"]);
  });
});

describe("companionSite", () => {
  it("takes the project address and a public key", () => {
    expect(companionSite({ url: `${CONFIG.url}/`, publishableKey: KEY })).toEqual({ url: CONFIG.url, key: KEY });
  });

  it("never offers a secret key, or an address battlehoned refuses", () => {
    const service = `x${"y".repeat(12)}.${Buffer.from('{"role":"service_role"}').toString("base64url")}.${"z".repeat(12)}`;
    for (const publishableKey of [`sb_secret_${"c".repeat(12)}`, service]) {
      expect(companionSite({ url: CONFIG.url, publishableKey })).toBeNull();
    }
    for (const url of ["http://127.0.0.1:54321", "https://abcdefgh.supabase.co:8443", "https://a.example/path"]) {
      expect(companionSite({ url, publishableKey: KEY })).toBeNull();
    }
  });
});

describe("setupLine", () => {
  // The same vector is in lab/core/tests/test_cli_sync_setup_line.py.
  const VECTOR =
    "wls1.aHR0cHM6Ly9hYmNkZWZnaC5zdXBhYmFzZS5jbwpzYl9wdWJsaXNoYWJsZV9jb25zdHJ1Y3RlZF9rZXlfMQp" +
    "3bGlfYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJ" +
    "hYg";

  it("packs the address, public key and code into shell-safe text battlehoned reads", () => {
    const line = setupLine(
      { url: "https://abcdefgh.supabase.co", key: ["sb_publishable", "constructed_key_1"].join("_") },
      `wli_${"ab".repeat(32)}`,
      null,
    );
    expect(line).toBe(VECTOR);
    expect(line).toMatch(/^wls1\.[A-Za-z0-9_-]+$/);
  });

  it("adds this web app's https origin, and leaves out one battlehoned would refuse", () => {
    const site = { url: CONFIG.url, key: KEY };
    const fields = (web: string | null) =>
      Buffer.from((setupLine(site, CODE, web) ?? "").slice(5), "base64url").toString("utf-8").split("\n");
    expect(fields("https://wowlab-peach.vercel.app")).toEqual([
      CONFIG.url,
      KEY,
      CODE,
      "https://wowlab-peach.vercel.app",
    ]);
    for (const web of ["http://localhost:3000", "https://a.example:8443", "https://a.example/x", "null", null]) {
      expect(fields(web)).toEqual([CONFIG.url, KEY, CODE]);
    }
  });

  it("makes none from anything but a login code", () => {
    expect(setupLine({ url: CONFIG.url, key: KEY }, "wli_x; rm -rf ~", null)).toBeNull();
  });
});

describe("the steps", () => {
  const site = { url: CONFIG.url, key: KEY };

  it("offers the button and no code until it is pressed", () => {
    const html = renderToStaticMarkup(<LoginCode site={site} />);
    expect(html).toContain("Make my setup line");
    expect(html).not.toContain("wli_");
    expect(html).not.toContain("wls1.");
  });

  it("writes one line that sets up everything and names the host battlehoned will ask about", () => {
    const html = renderToStaticMarkup(<SetupSteps site={site} code={CODE} web={null} />);
    const line = setupLine(site, CODE, null) ?? "";
    expect(html).toContain(`battlehoned setup &#x27;${line}&#x27;`);
    expect(html).toContain("uv tool install --python 3.12 --upgrade &#x27;battlehoned[tray]&gt;=0.8.0&#x27;");
    expect(html).toContain(">abcdefgh.supabase.co<");
    // The official site: the program names battlehoned.com and never prints the "Open the site" line.
    expect(html).toContain("Connect this computer to battlehoned.com?");
    expect(html).toContain("If it says the address is not the official site, press Enter (no) and make a new line here.");
    expect(html).toContain("Where the site keeps its data");
    expect(html).not.toContain("Open the site");
    expect(html).toContain("Copy the setup line alone");
    expect(html).toContain("If you see red text or an error");
    expect(html).toContain("quit it from its icon first");
    expect(html).toContain("You are done when your prompt is back");
    // M30-20: what Enter does, said once, and the line is not to be shared.
    expect(html).toContain("Each question shows what Enter does");
    expect(html).toContain("(y or n; Enter for yes)");
    expect(html).toContain("Send this to battlehoned.com …?");
    expect(html).toContain("Allow battlehoned to send these");
    expect(html).toContain("is no unless you type");
    expect(html).not.toContain("When it asks whether to send");
    expect(html).toContain("There is no character to send yet");
    expect(html).not.toContain("for yes <code>");
    expect(html).toContain("Make this line yourself and don’t share it.");
    expect(html).toContain("Someone who gives you theirs would connect your computer to their account.");
    expect(html).not.toContain("When it says it is done");
    expect(html).toContain("Copy the line");
    expect(html).not.toContain("sync setup");
    expect(html).not.toContain("sync config");
    expect(html).not.toContain("No copy");
    expect(html).not.toContain("wli_");
    // Close the game first, open a terminal, paste, then play.
    const order = ["connect-close", "connect-terminal", "setup-line", "connect-see", "connect-combatlog"].map((id) =>
      html.indexOf(id),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
  });

  it("draws the official words first when it does not know the address yet (server and browser agree)", () => {
    const html = renderToStaticMarkup(<SetupSteps site={site} code={CODE} />);
    expect(html).toContain("Connect this computer to battlehoned.com?");
    expect(html).not.toContain("Open the site");
  });

  it("quotes the send question as it is printed, with the name that can stand inside it", () => {
    const html = renderToStaticMarkup(<SetupSteps site={site} code={CODE} web={null} />);
    expect(html).toContain("Send this to battlehoned.com …?");
    expect(html).toContain("where the site keeps its data");
  });

  it("keeps the old check on a copy of the site served from another address", () => {
    const html = renderToStaticMarkup(<SetupSteps site={site} code={CODE} web="https://my.example.org" />);
    expect(html).toContain("Open the site");
    expect(html).toContain(">abcdefgh.supabase.co<");
    expect(html).not.toContain("Connect this computer to battlehoned.com?");
  });

  it("tells a player with no terminal how to open one, and never says the other word", () => {
    const html = renderToStaticMarkup(<SetupSteps site={site} code={null} web={null} />);
    expect(html).toContain("press Command and Space");
    expect(html).toContain("Close World of Warcraft");
    expect(html).not.toMatch(/twink/i);
  });

  it("says so when the deployment has nothing battlehoned accepts", () => {
    expect(renderToStaticMarkup(<LoginCode site={null} />)).toContain("connect-unavailable");
  });
});
