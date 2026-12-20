/**
 * Record replay fixtures for the Blizzard character-import client (M7-01).
 *
 * This is a ONE-TIME, LOCAL step. It is the only place that makes a live
 * Blizzard API call; tests and CI never do (ADR-0009). It reads the owner's
 * credentials from the gitignored `.env` at the repo root, performs the OAuth2
 * client-credentials flow, fetches a named character's profile, ANONYMIZES it
 * (name / realm / guild / ids replaced with neutral placeholders), REDACTS the
 * access token, and writes the result under `fixtures/blizzard/`.
 *
 * Re-record command (run from the repo root, credentials in `.env`):
 *
 *   pnpm --filter wow-data record-blizzard -- --region us --realm <realm-slug> --character <name>
 *
 * The committed fixtures contain NO secret, NO access token, and NO personal
 * character identity — only the structural class / spec / level shape the M4
 * wizard consumes. `tests/blizzard-fixtures-no-secrets.test.ts` + the gitleaks
 * CI check enforce this.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { argv, exit, loadEnvFile, stderr, stdout } from "node:process";
import { fileURLToPath } from "node:url";

import { BlizzardClient, type BlizzardRegion, type FetchLike } from "../src/blizzard/client.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = join(HERE, "..");
const REPO_ROOT = join(PACKAGE_ROOT, "..", "..");
const FIXTURES_DIR = join(PACKAGE_ROOT, "fixtures", "blizzard");

const REDACTED = "<REDACTED>";

function log(msg: string): void {
  stdout.write(msg + "\n");
}

function parseArgs(args: string[]): {
  region: BlizzardRegion;
  realm: string;
  character: string;
} {
  const out = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a !== undefined && a.startsWith("--")) {
      const key = a.slice(2);
      const val = args[i + 1];
      if (val === undefined || val.startsWith("--")) {
        throw new Error(`Missing value for --${key}`);
      }
      out.set(key, val);
      i++;
    }
  }
  const region = (out.get("region") ?? "us") as BlizzardRegion;
  const realm = out.get("realm");
  const character = out.get("character");
  if (!realm || !character) {
    throw new Error(
      "Usage: record-blizzard -- --region <us|eu|kr|tw> --realm <realm-slug> --character <name>",
    );
  }
  return { region, realm, character };
}

/**
 * Deep-replace every occurrence of the real character name and realm identifier
 * (case-insensitive) in all string values with neutral placeholders, then null
 * out the guild block, character/realm ids and the last-login timestamp. This
 * belt-and-braces pass also scrubs the many nested `href` strings that embed the
 * realm slug and character name.
 */
function anonymize(value: unknown, real: { name: string; realm: string }): unknown {
  const nameRe = new RegExp(escapeRe(real.name), "gi");
  const realmRe = new RegExp(escapeRe(real.realm), "gi");
  const walk = (node: unknown): unknown => {
    if (typeof node === "string") {
      return node.replace(nameRe, "adventurer").replace(realmRe, "test-realm");
    }
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (node && typeof node === "object") {
      const obj = node as Record<string, unknown>;
      const dropped = new Set(["guild", "last_login_timestamp"]);
      return Object.fromEntries(
        Object.entries(obj)
          .filter(([k]) => !dropped.has(k))
          .map(([k, v]) => [k, walk(v)] as const),
      );
    }
    return node;
  };
  const scrubbed = walk(value) as Record<string, unknown>;
  // Neutralize account/profile ids and human-readable names on the top-level
  // character and its realm block.
  if (typeof scrubbed.id === "number") scrubbed.id = 1;
  if (typeof scrubbed.name === "string") scrubbed.name = "Adventurer";
  const realm = scrubbed.realm as Record<string, unknown> | undefined;
  if (realm && typeof realm === "object") {
    if (typeof realm.id === "number") realm.id = 1;
    if (typeof realm.name === "string") realm.name = "Test Realm";
    if (typeof realm.slug === "string") realm.slug = "test-realm";
    // The realm's own reference href embeds a numeric realm id — neutralize it.
    realm.key = { href: "https://us.api.blizzard.com/data/wow/realm/1?namespace=dynamic-us" };
  }
  return scrubbed;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function write(name: string, data: unknown): void {
  mkdirSync(FIXTURES_DIR, { recursive: true });
  const file = join(FIXTURES_DIR, name);
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  log(`  wrote fixtures/blizzard/${name}`);
}

async function main(): Promise<void> {
  const { region, realm, character } = parseArgs(argv.slice(2));

  // Load BLIZZARD_CLIENT_ID / BLIZZARD_CLIENT_SECRET from the repo-root .env.
  try {
    loadEnvFile(join(REPO_ROOT, ".env"));
  } catch {
    // .env may already be in process.env; fall through and validate below.
  }
  const clientId = process.env.BLIZZARD_CLIENT_ID;
  const clientSecret = process.env.BLIZZARD_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    stderr.write(
      "BLIZZARD_CLIENT_ID / BLIZZARD_CLIENT_SECRET missing from .env — cannot record. " +
        "Ask the owner (see docs/DATA_SOURCES.md).\n",
    );
    exit(1);
  }

  // A recording wrapper around global fetch: capture each raw JSON body keyed by
  // path so nothing but the client's own requests are made. The Authorization
  // header (Basic secret / Bearer token) is NEVER captured.
  const captures = new Map<string, { status: number; body: unknown }>();
  const recordingFetch: FetchLike = async (url, init) => {
    const res = await fetch(url, init as RequestInit);
    const text = await res.text();
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    captures.set(url, { status: res.status, body });
    return {
      ok: res.ok,
      status: res.status,
      json: async () => body,
      text: async () => text,
    };
  };

  const client = new BlizzardClient({
    clientId,
    clientSecret,
    region,
    fetch: recordingFetch,
  });

  log(`OAuth client-credentials flow (region ${region})…`);
  await client.getAccessToken();
  log("  token acquired (held in memory only; never written).");

  log(`Fetching character ${character} @ ${realm} (${region})…`);
  const imported = await client.importCharacter(realm, character);
  log(
    `  level ${imported.level}, class ${imported.class.name} (${imported.class.id}), ` +
      `spec ${imported.spec.name} (${imported.spec.id}).`,
  );

  log(`Fetching talent loadout (specializations) for ${character} @ ${realm}…`);
  const loadout = await client.importCharacterLoadout(realm, character);
  log(`  spec ${loadout.specId}, ${loadout.talentSpellIds.length} selected talent spell ids.`);

  // Locate the captured raw bodies by matching the request URLs. The
  // specializations endpoint lives under the same character path with a
  // `/specializations` suffix, so match it first.
  let tokenCapture: { status: number; body: unknown } | undefined;
  let profileCapture: { status: number; body: unknown } | undefined;
  let specializationsCapture: { status: number; body: unknown } | undefined;
  for (const [url, cap] of captures) {
    if (url.includes("oauth.battle.net/token")) tokenCapture = cap;
    else if (url.includes("/specializations")) specializationsCapture = cap;
    else if (url.includes("/profile/wow/character/")) profileCapture = cap;
  }

  // Token fixture: shape only, access token REDACTED. Never write the real token.
  if (tokenCapture && tokenCapture.body && typeof tokenCapture.body === "object") {
    const body = { ...(tokenCapture.body as Record<string, unknown>) };
    if ("access_token" in body) body.access_token = REDACTED;
    // `sub` is the app/account subject id (a 32-hex identifier) — redact it too.
    if ("sub" in body) body.sub = REDACTED;
    write("token-response.json", body);
  }

  // Character profile fixture: fully anonymized.
  if (profileCapture) {
    const anon = anonymize(profileCapture.body, { name: character, realm });
    write("character-profile-summary.json", anon);
  }

  // Character specializations (talent loadout) fixture: fully anonymized. Only
  // spell ids/names and loadout structure matter to the wizard; the recorder's
  // deep walk scrubs the character/realm identity out of the nested hrefs. A
  // real capture replaces the committed SYNTHETIC one; drop its `_provenance`.
  if (specializationsCapture) {
    const anon = anonymize(specializationsCapture.body, { name: character, realm }) as Record<
      string,
      unknown
    >;
    delete anon._provenance;
    write("character-specializations.json", anon);
  }

  log("Done. Review the fixtures, then run: pnpm --filter wow-data test");
}

main().catch((err) => {
  stderr.write(String(err instanceof Error ? err.message : err) + "\n");
  exit(1);
});
