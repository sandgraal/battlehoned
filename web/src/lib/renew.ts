/**
 * Keeping a player signed in (M31-18): the one place a refresh token is
 * traded for a new session. `proxy.ts` calls it before anything reads the
 * session.
 *
 * Supabase replaces the refresh token at each use and ends the whole session
 * when an old one comes back too late. Requests that arrive together are safe
 * without any state shared between servers, because of its two exceptions
 * (supabase.com/docs/guides/auth/sessions, read 2026-12-24):
 *
 * - a token used again within the reuse interval (10 seconds) is answered;
 * - the parent of the newest token is answered with that newest token, however
 *   late. So an answer that was lost, or cut off by the timeout here, costs
 *   nothing: the browser asks again with the token it still has.
 *
 * Requests that meet in one server share one call as well.
 *
 * The site's servers share few addresses, and Supabase counts renewals by
 * address, so a made-up refresh token must not reach it. Every request here
 * brings the access token too, expired or not, and its signature is checked
 * first (`jwks.ts`): no signed token, no call. Calls are then counted by that
 * token's session as well as by address, and an answer for another session than
 * the token's is not used.
 *
 * What comes back is one of four:
 * - `renewed`: the new tokens, and how long the sign-in still lasts;
 * - `ended`: Supabase refuses the token, or the 30 days are over (the session
 *   is then revoked too). The cookies go.
 * - `unproved`: the two tokens do not show that this browser held a session.
 *   Supabase was not asked, so nothing is known to have ended. The cookies go.
 * - `unavailable`: no answer, or one that says nothing about the token. The
 *   cookies stay. After an outage nobody is asked for ten seconds, so a slow
 *   auth server costs a request three seconds at most, and most requests none.
 *
 * No token is ever logged.
 */

import { createVerifier } from "./jwks";
import { clientKey, RateLimiter } from "./ratelimit";
import { SIGNED_IN_S, sessionId, signedInAt, type Held } from "./sessioncookies";
import type { SupabaseConfig } from "./supabaseconfig";

export type Renewal =
  | {
      kind: "renewed";
      accessToken: string;
      expiresIn: number;
      refreshToken: string;
      /** Seconds until 30 days after the sign-in. */
      left: number;
    }
  | { kind: "ended" }
  | { kind: "unproved" }
  | { kind: "unavailable" };

export interface RenewDeps {
  fetch?: typeof fetch;
  now?: () => number;
  log?: (line: string) => void;
  timeoutMs?: number;
}

export type Renewer = (config: SupabaseConfig, held: Held, headers: Headers) => Promise<Renewal>;

const TIMEOUT_MS = 3000;
const PAUSE_MS = 10_000;
/** Calls a minute per address and per session: a browser needs one an hour. */
const CALLS = 20;
const SESSION_CALLS = 10;
/** Calls a minute in all, while the signing keys cannot be had. */
const UNCHECKED_CALLS = 5;

/** A refresh token's shape (12 characters, or the newer signed form); nothing else is sent on. */
const REFRESH = /^[A-Za-z0-9_-]{12,512}$/;
const ACCESS = /^[A-Za-z0-9._-]{8,4096}$/;

/** The error codes that say the token or its session is over. */
const OVER = new Set([
  "refresh_token_not_found",
  "refresh_token_already_used",
  "session_not_found",
  "session_expired",
  "user_banned",
  "user_not_found",
  "validation_failed",
]);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

export function createRenewer(deps: RenewDeps = {}): Renewer {
  const send = deps.fetch ?? ((input, init) => fetch(input, init));
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line) => { console.error(line); });
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_MS;
  const verify = createVerifier({ fetch: send, now });
  const byAddress = new RateLimiter(CALLS, 60_000);
  const bySession = new RateLimiter(SESSION_CALLS, 60_000);
  const unchecked = new RateLimiter(UNCHECKED_CALLS, 60_000);
  const running = new Map<string, Promise<Renewal>>();
  let pausedUntil = 0;

  const post = (config: SupabaseConfig, path: string, headers: Record<string, string>, body?: string) =>
    send(`${config.url.replace(/\/+$/, "")}/auth/v1/${path}`, {
      method: "POST",
      headers: { apikey: config.publishableKey, ...headers },
      body,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });

  function down(why: string): Renewal {
    pausedUntil = now() + PAUSE_MS;
    log(`session renewal: ${why}`);
    return { kind: "unavailable" };
  }

  async function ask(config: SupabaseConfig, refreshToken: string, session: string | null): Promise<Renewal> {
    let status: number;
    let body: unknown;
    try {
      const res = await post(
        config,
        "token?grant_type=refresh_token",
        { "Content-Type": "application/json" },
        JSON.stringify({ refresh_token: refreshToken }),
      );
      status = res.status;
      const text = await res.text();
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    } catch {
      return down("no answer");
    }
    const answer = isRecord(body) ? body : {};
    if (status >= 500 || status === 429) return down(`status=${status}`);
    if (status !== 200) {
      const code = answer.error_code ?? answer.code;
      if (status < 500 && ((typeof code === "string" && OVER.has(code)) || answer.error === "invalid_grant")) {
        return { kind: "ended" };
      }
      // A refused key, or two renewals waiting on each other (409): nothing about this token.
      log(`session renewal: status=${status}`);
      return { kind: "unavailable" };
    }
    const { access_token: access, refresh_token: refresh, expires_in: expiresIn } = answer;
    if (typeof access !== "string" || !ACCESS.test(access) || typeof refresh !== "string" || !REFRESH.test(refresh)) {
      return down("unreadable answer");
    }
    const since = signedInAt(access);
    const left = since === null ? 0 : Math.floor((since - now()) / 1000) + SIGNED_IN_S;
    const other = sessionId(access) !== session;
    if (left <= 0 || other) {
      if (since === null) log("session renewal: no sign-in time in the token");
      // Over: this session ends at Supabase too, not only in this browser.
      await post(config, "logout?scope=local", { Authorization: `Bearer ${access}` }).catch(() => undefined);
      return { kind: other ? "unproved" : "ended" };
    }
    return {
      kind: "renewed",
      accessToken: access,
      expiresIn: typeof expiresIn === "number" && expiresIn > 0 ? Math.floor(expiresIn) : 60,
      refreshToken: refresh,
      left,
    };
  }

  /** Check the proof, count the call, and make it. */
  async function renew(config: SupabaseConfig, access: string, refresh: string, address: string): Promise<Renewal> {
    const proof = await verify(config, access);
    if (proof.kind === "forged") return { kind: "unproved" };
    if (proof.kind === "unknown-key") return { kind: "unavailable" };
    const signed = proof.kind === "signed";
    const allowed =
      (signed ? bySession.take(proof.session, now()) : unchecked.take("all", now())).ok &&
      byAddress.take(address, now()).ok;
    if (!allowed || now() < pausedUntil) return { kind: "unavailable" };
    return ask(config, refresh, signed ? proof.session : sessionId(access));
  }

  return async (config, { access, refresh }, headers) => {
    if (!access || !ACCESS.test(access) || !refresh || !REFRESH.test(refresh)) return { kind: "unproved" };
    const key = `${access} ${refresh}`;
    const shared = running.get(key);
    if (shared) return shared;
    if (now() < pausedUntil) return { kind: "unavailable" };
    const asked = renew(config, access, refresh, clientKey(headers)).finally(() => running.delete(key));
    running.set(key, asked);
    return asked;
  };
}

/** This server's own. */
export const renewSession = createRenewer();
