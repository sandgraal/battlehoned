import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "@playwright/test";

const [label, out] = process.argv.slice(2);
const fx = (p) => JSON.parse(readFileSync(new URL(`./fixtures/${p}.json`, import.meta.url)));
const USER = "99999999-9999-4999-8999-999999999999";
const id = (n) => `0000000${n}-0000-4000-8000-000000000000`;
const who = (n, name, cls, level, at) => ({ id: id(n), player_id: USER, name, realm: "Testrealm", region: "us", class_name: cls, level, snapshot_at: at });
const rep = (kind, path, character_id = id(1)) => ({ character_id, kind, body: fx(path).body, synced_at: "2026-12-14T12:00:00Z", schema_version: null });
const listed = [{ region: "us", name: "Listed-One" }, { region: "us", name: "Listed-Two" }];
const characters = [
  who(1, "Sandgraal-Rizzen", "WARLOCK", 30, "2026-12-23T10:00:00Z"),
  who(2, "Second-Character", "MAGE", 19, "2026-12-01T10:00:00Z"),
  who(3, "Third-Character", "ROGUE", 12, "2026-11-20T10:00:00Z"),
];
const reports = [
  rep("char gear", "character/level-30/char-gear"), rep("char twink", "character/level-30/char-twink"),
  rep("talents char", "character/level-30/talents-char"), rep("char history", "character/level-30/char-history"),
  rep("char spells", "character/level-30/char-spells"), rep("binds coach", "reports/binds-coach"),
  rep("macros list", "reports/macros-list"), rep("macros check", "reports/macros-check"), rep("snap list", "reports/snap-list"),
];
const match = { id: id(7), match_id: "m-1", character_id: id(1), map_name: "Warsong Gulch", bracket: "30-39", started_at: "2026-12-20T20:00:00Z", duration_seconds: 912, result: "win", status: "final", damage: 41200, healing: 0, killing_blows: 7, deaths: 2 };
const STATES = {
  full: { characters, reports, matches: [match], bnet_listed: listed },
  "synced-nothing-else": { characters, reports: [reports[0]] },
  "blizzard-only": { bnet_listed: listed },
  "no-characters": {},
};
let state = {};
const db = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  let body = { id: USER, aud: "authenticated" };
  if (url.pathname !== "/auth/v1/user") {
    let rows = state[url.pathname.replace("/rest/v1/", "")] ?? [];
    for (const [k, v] of url.searchParams) {
      const m = /^(eq|in)\.(.*)$/.exec(v);
      if (!m) continue;
      const values = m[1] === "eq" ? [m[2]] : m[2].slice(1, -1).split(",").map((s) => s.replace(/^"|"$/g, ""));
      rows = rows.filter((r) => !(k in r) || values.includes(String(r[k])));
    }
    body = (req.headers.accept ?? "").includes("vnd.pgrst.object") ? (rows[0] ?? null) : rows;
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
});
await new Promise((r) => db.listen(0, "127.0.0.1", r));
const port = 3871;
const origin = `http://127.0.0.1:${port}`;
const site = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], {
  env: { ...process.env, NEXT_PUBLIC_SITE_URL: origin, NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${db.address().port}`, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_stand_in", SUPABASE_SERVICE_ROLE_KEY: "", BLIZZARD_CLIENT_ID: "none", BLIZZARD_CLIENT_SECRET: "none" },
  stdio: "ignore",
});
for (let i = 0; i < 100; i++) { if (await fetch(`${origin}/api/plans`).catch(() => null)) break; await new Promise((r) => setTimeout(r, 300)); }
const browser = await chromium.launch();
try {
  const states = label === "before" ? ["full", "blizzard-only", "no-characters", "synced-nothing-else"] : Object.keys(STATES);
  for (const name of [...states, "signed-out"]) {
    state = STATES[name] ?? {};
    for (const scheme of ["light", "dark"]) {
      for (const [w, h] of [[1280, 800], [375, 812]]) {
        const context = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme });
        if (name !== "signed-out") await context.addCookies([{ name: "wl_access", value: "stand.in.token", url: origin }]);
        const page = await context.newPage();
        await page.route((u) => u.origin !== origin, (r) => r.abort());
        await page.goto(`${origin}/`, { waitUntil: "networkidle" });
        await page.screenshot({ path: `${out}/${label}-${name}-${scheme}-${w}.png` });
        if (scheme === "dark") {
          await page.screenshot({ path: `${out}/${label}-${name}-${scheme}-${w}-full.png`, fullPage: true });
          if (w === 1280) console.log(`--- ${label} ${name}\n${(await page.locator("main").innerText()).replace(/\n{2,}/g, "\n")}`);
          const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          if (over > 1) console.log("OVERFLOW", name, w, over);
        }
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
  site.kill();
  db.closeAllConnections();
  db.close();
}
