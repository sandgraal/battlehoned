/**
 * Whether an access token was signed by this project's Supabase Auth (M31-18),
 * by the public keys it publishes (`/auth/v1/.well-known/jwks.json`, ES256).
 * An expired token still counts: it proves its bearer held a session here.
 *
 * The keys are kept for an hour. A token naming a key that is not among them
 * has them fetched again, at most once a minute, so made-up tokens cannot
 * drive fetches; after a fetch that failed, ten seconds later.
 */

import type { SupabaseConfig } from "./supabaseconfig";

/**
 * - `signed`: by a known key, and for this session;
 * - `forged`: not a token of this project;
 * - `unknown`: there is no such key to check it with. The keys could not be
 *   fetched, or Supabase does not list this one (yet: its own cache is ten
 *   minutes).
 */
export type Proof = { kind: "signed"; session: string } | { kind: "forged" | "unknown" };

export type Verifier = (config: SupabaseConfig, token: string) => Promise<Proof>;

const KEEP_MS = 60 * 60_000;
const AGAIN_MS = 60_000;
const AFTER_FAILURE_MS = 10_000;
const TIMEOUT_MS = 1500;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

function part(text: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
    return isRecord(v) ? v : null;
  } catch {
    return null;
  }
}

export function createVerifier(deps: { fetch?: typeof fetch; now?: () => number; log?: (line: string) => void } = {}): Verifier {
  const send = deps.fetch ?? ((input, init) => fetch(input, init));
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line) => { console.error(line); });
  let keys: Map<string, CryptoKey> | null = null;
  let fetchedAt = -Infinity;
  let notBefore = -Infinity;
  let running: Promise<void> | null = null;

  async function load(config: SupabaseConfig): Promise<void> {
    try {
      const res = await send(`${config.url.replace(/\/+$/, "")}/auth/v1/.well-known/jwks.json`, {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body: unknown = res.ok ? await res.json() : null;
      if (!isRecord(body) || !Array.isArray(body.keys)) throw new Error("no key set");
      const found = new Map<string, CryptoKey>();
      for (const k of (body.keys as unknown[]).slice(0, 20)) {
        if (!isRecord(k) || k.kty !== "EC" || k.crv !== "P-256") continue;
        const { kid, x, y } = k;
        if (typeof kid !== "string" || typeof x !== "string" || typeof y !== "string") continue;
        const jwk = { kty: "EC", crv: "P-256", x, y };
        found.set(kid, await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]));
      }
      keys = found;
      fetchedAt = now();
      if (found.size === 0) log("session renewal: Supabase lists no ES256 signing key");
    } catch {
      // The keys already held, if any, stay in use.
      notBefore = now() + AFTER_FAILURE_MS;
      log("session renewal: the signing keys could not be fetched");
    }
  }

  /** Fetch the keys, one fetch at a time and at most one a minute. */
  async function refresh(config: SupabaseConfig): Promise<void> {
    if (running === null) {
      if (now() < notBefore) return;
      notBefore = now() + AGAIN_MS;
      running = load(config).finally(() => {
        running = null;
      });
    }
    await running;
  }

  return async (config, token) => {
    const [head = "", body = "", signature = "", ...more] = token.split(".");
    const header = part(head);
    const claims = part(body);
    const session = claims?.session_id;
    if (
      more.length > 0 ||
      typeof session !== "string" ||
      session === "" ||
      typeof header?.kid !== "string" ||
      claims?.iss !== `${config.url.replace(/\/+$/, "")}/auth/v1`
    ) {
      return { kind: "forged" };
    }
    const kid = header.kid;
    if (now() - fetchedAt > KEEP_MS || !keys?.has(kid)) await refresh(config);
    const key = keys?.get(kid);
    if (!key) return { kind: "unknown" };
    const good =
      header.alg === "ES256" &&
      (await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        key,
        Buffer.from(signature, "base64url"),
        Buffer.from(`${head}.${body}`),
      ));
    return good ? { kind: "signed", session } : { kind: "forged" };
  };
}
