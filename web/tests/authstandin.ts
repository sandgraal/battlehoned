/**
 * A stand-in for Supabase Auth's sessions, for the unit and the browser tests:
 * it issues, rotates and refuses refresh tokens by the rules of
 * supabase.com/docs/guides/auth/sessions and of the server's own source
 * (github.com/supabase/auth, internal/tokens/service.go), read 2026-12-24:
 *
 * - a refresh token is replaced at each use;
 * - the parent of the session's newest token is answered with that newest token;
 * - any other used token is answered within the reuse interval (10 s) of its
 *   first use, with a new token, and after it ends the whole session.
 *
 * Access tokens are signed ES256 with a key made for the run, and the key set is
 * published as Supabase's is.
 */

import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";

export const STANDIN_USER = "99999999-9999-4999-8999-999999999999";

interface Refresh {
  token: string;
  session: string;
  parent: string | null;
  usedAt: number | null;
}

export interface Reply {
  status: number;
  body: unknown;
}

interface Key {
  kid: string;
  secret: KeyObject;
  open: KeyObject;
}

function makeKey(kid: string): Key {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return { kid, secret: privateKey, open: publicKey };
}

const REUSE_MS = 10_000;
const refused = (code: string): Reply => ({ status: 400, body: { code: 400, error_code: code, msg: "Invalid Refresh Token" } });

export class AuthStandIn {
  /** Where it answers, less `/auth/v1`: what its tokens name as their issuer. */
  url = "https://example.supabase.co";
  /** Seconds an access token lasts. */
  accessLife = 3600;
  /** How it answers: as it should, with a 503, or not at all. */
  mode: "up" | "down" | "silent" = "up";
  /** Added to the clock, in ms. */
  ahead = 0;
  readonly sessions = new Map<string, { signedIn: number }>();
  /** Calls to the token endpoint, and how many replaced a token. */
  asked = 0;
  rotated = 0;
  /** The published keys; the last one signs. */
  keys: Key[] = [makeKey("key-1")];
  /** Fetches of the key set, and whether it answers. */
  keyFetches = 0;
  keysUp = true;
  private tokens: Refresh[] = [];
  private n = 0;

  now(): number {
    return Date.now() + this.ahead;
  }

  /** A new session, signed in to `ago` ms before now. */
  signIn(ago = 0): { access: string; refresh: string; session: string } {
    const session = `00000000-0000-4000-9000-${String(++this.n).padStart(12, "0")}`;
    this.sessions.set(session, { signedIn: this.now() - ago });
    return { access: this.access(session), refresh: this.issue(session, null), session };
  }

  access(session: string, life = this.accessLife): string {
    const key = this.keys.at(-1);
    if (!key) throw new Error("no key");
    const part = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const at = Math.floor(this.now() / 1000);
    const since = Math.floor((this.sessions.get(session)?.signedIn ?? this.now()) / 1000);
    const claims = { iss: `${this.url}/auth/v1`, sub: STANDIN_USER, session_id: session, iat: at, exp: at + life, jti: ++this.n, amr: [{ method: "otp", timestamp: since }] };
    const text = `${part({ alg: "ES256", kid: key.kid, typ: "JWT" })}.${part(claims)}`;
    return `${text}.${sign("sha256", Buffer.from(text), { key: key.secret, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
  }

  /** A new signing key takes over; the old one stays published. */
  rotateKey(kid: string): void {
    this.keys = [...this.keys, makeKey(kid)];
  }

  private issue(session: string, parent: string | null): string {
    const token = `refresh${String(++this.n).padStart(5, "0")}`;
    this.tokens.push({ token, session, parent, usedAt: null });
    return token;
  }

  /** POST /token?grant_type=refresh_token */
  refresh(token: string): Reply {
    this.asked += 1;
    const known = this.tokens.find((t) => t.token === token);
    if (!known || !this.sessions.has(known.session)) return refused("refresh_token_not_found");
    let next: string;
    if (known.usedAt === null) {
      known.usedAt = this.now();
      next = this.issue(known.session, token);
      this.rotated += 1;
    } else {
      const newest = this.tokens.filter((t) => t.session === known.session && t.usedAt === null).at(-1);
      if (newest?.parent === token) {
        next = newest.token;
      } else if (this.now() - known.usedAt <= REUSE_MS) {
        next = this.issue(known.session, token);
        this.rotated += 1;
      } else {
        this.sessions.delete(known.session);
        return refused("refresh_token_already_used");
      }
    }
    return {
      status: 200,
      body: {
        access_token: this.access(known.session),
        token_type: "bearer",
        expires_in: this.accessLife,
        refresh_token: next,
        user: { id: STANDIN_USER },
      },
    };
  }

  private sessionOf(access: string): string | null {
    try {
      const c = JSON.parse(Buffer.from(access.split(".")[1] ?? "", "base64url").toString()) as { session_id: string; exp: number };
      return this.sessions.has(c.session_id) && c.exp * 1000 > this.now() ? c.session_id : null;
    } catch {
      return null;
    }
  }

  /** What `/auth/v1/<path>` answers; null for no answer. */
  answer(path: string, bearer: string, body: string): Reply | null {
    if (path === ".well-known/jwks.json") {
      this.keyFetches += 1;
      if (!this.keysUp) return { status: 503, body: { message: "constructed outage" } };
      return { status: 200, body: { keys: this.keys.map((k) => ({ ...k.open.export({ format: "jwk" }), kid: k.kid, alg: "ES256", use: "sig" })) } };
    }
    if (this.mode === "silent") return null;
    if (this.mode === "down") return { status: 503, body: { message: "constructed outage" } };
    if (path === "token") return this.refresh((JSON.parse(body) as { refresh_token: string }).refresh_token);
    const session = this.sessionOf(bearer);
    if (session === null) return { status: 403, body: { code: 403, error_code: "session_not_found", msg: "constructed" } };
    if (path === "logout") {
      this.sessions.delete(session);
      return { status: 204, body: null };
    }
    return { status: 200, body: { id: STANDIN_USER, aud: "authenticated" } };
  }

  /** A `fetch` that reaches this and nothing else. */
  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const bearer = (new Headers(init?.headers).get("authorization") ?? "").replace(/^Bearer /, "");
    await Promise.resolve();
    const got = this.answer(url.pathname.replace("/auth/v1/", ""), bearer, typeof init?.body === "string" ? init.body : "");
    if (got === null) {
      return new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => { reject(new Error("timeout")); });
      });
    }
    return new Response(got.status === 204 ? null : JSON.stringify(got.body), { status: got.status });
  };
}
