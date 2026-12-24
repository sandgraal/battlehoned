import { NextResponse, type NextRequest } from "next/server";

import { oldHostTarget } from "@/lib/oldhost";
import { ownOrigin } from "@/lib/origin";
import { renewSession } from "@/lib/renew";
import {
  clearedCookies,
  expiresAt,
  hasPlainNames,
  heldSession,
  plainGone,
  sessionCookies,
  SESSION_COOKIES,
  SIGNED_IN_S,
  signedInAt,
  withSession,
} from "@/lib/sessioncookies";
import { supabaseConfig } from "@/lib/supabaseconfig";

/** An access token this close to its end is renewed already. */
const SOON_MS = 60_000;

/** Never renewed for: the sign-in itself, the scheduled jobs, and files. */
const NO_SESSION = /^\/api\/(auth\/bnet|cron)\/|\.[A-Za-z0-9]+$/;

/**
 * These clear the cookies themselves, so a renewal is for the request alone:
 * two answers to one cookie on one response would leave it to their order.
 * When the route fails, the browser's older token is still answered (renew.ts).
 */
const ENDS_SESSION = ["/api/auth/signout", "/api/account/delete", "/api/account/unlink"];

interface Session {
  /** The Cookie header the page or route gets, when it differs from the browser's. */
  forward?: string;
  /** What the browser is told. */
  set: string[];
}

/** This request's session, renewed when it ran out (M31-18). */
async function session(request: NextRequest): Promise<Session> {
  const header = request.headers.get("cookie");
  const held = heldSession(header);
  const { access, refresh } = held;
  const path = request.nextUrl.pathname;
  const config = supabaseConfig(process.env);
  if ((!access && !refresh) || !config || NO_SESSION.test(path)) return { set: [] };
  const secure = ownOrigin(process.env, request.headers)?.startsWith("https://") ?? true;
  const ends = ENDS_SESSION.includes(path);
  const until = access ? expiresAt(access) : null;
  const left = until === null ? 0 : until - Date.now();
  if (left > SOON_MS || (left > 0 && !refresh)) {
    // Still good. Under the names from before the prefix, it is moved over.
    if (!secure || !hasPlainNames(header) || ends || !access) return { set: [] };
    const moved = { accessToken: access, expiresIn: Math.floor(left / 1000), refreshToken: refresh ?? undefined };
    const since = signedInAt(access) ?? Date.now() + left - SIGNED_IN_S * 1000;
    const rest = refresh ? Math.floor((since - Date.now()) / 1000) + SIGNED_IN_S : moved.expiresIn;
    const has = SESSION_COOKIES.slice(2).some((name) => request.cookies.has(name));
    return { forward: withSession(header, held, true), set: has ? plainGone() : sessionCookies(moved, rest, true) };
  }
  if (!refresh) {
    // One Supabase will refuse, with nothing to renew it; a token that does not say is left to Supabase.
    return until === null ? { set: [] } : { forward: withSession(header, { access: null, refresh }, secure), set: clearedCookies(secure) };
  }

  const renewed = await renewSession(config, held, request.headers);
  switch (renewed.kind) {
    case "renewed":
      return {
        forward: withSession(header, { access: renewed.accessToken, refresh: renewed.refreshToken }, secure),
        set: ends ? [] : sessionCookies(renewed, renewed.left, secure),
      };
    case "unproved":
      // A route that ends the session is told there is one it cannot end.
      if (ends) return { forward: withSession(header, { access: null, refresh }, secure), set: [] };
      return { forward: withSession(header, { access: null, refresh: null }, secure), set: clearedCookies(secure) };
    case "ended":
      return { forward: withSession(header, { access: null, refresh: null }, secure), set: clearedCookies(secure) };
    case "unavailable":
      // Signed out for this request only, unless the old token still has a moment.
      return { forward: withSession(header, { access: left > 0 ? access : null, refresh }, secure), set: [] };
  }
}

/**
 * Sends page visitors from the old address to the new one, when switched on
 * (lib/oldhost.ts); keeps a signed-in player signed in; and draws the home page
 * for one.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const target = oldHostTarget(process.env, {
    method: request.method,
    host: request.headers.get("host"),
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    authorization: request.headers.get("authorization"),
  });
  // 307: the move can be switched off again, and a browser keeps no memory of it.
  if (target) return NextResponse.redirect(target, 307);

  const { forward, set } = await session(request);
  const headers = new Headers(request.headers);
  if (forward !== undefined) headers.set("cookie", forward);
  const init = forward === undefined ? undefined : { request: { headers } };
  let response: NextResponse;
  // With a session cookie, `/` is drawn for that visitor under the same address
  // (M31-16). Without one, the static page is served as before.
  if (request.nextUrl.pathname === "/" && SESSION_COOKIES.some((name) => request.cookies.has(name))) {
    const signedIn = request.nextUrl.clone();
    signedIn.pathname = "/home-signed-in";
    response = NextResponse.rewrite(signedIn, init);
  } else {
    response = NextResponse.next(init);
  }
  if (set.length > 0) {
    for (const cookie of set) response.headers.append("Set-Cookie", cookie);
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

export const config = {
  matcher: [
    {
      // Not run for the files the pages load or the images in public/, nor for a
      // link the router fetches ahead: that must not renew a session, and Next
      // hides the header from the function itself (`/` ahead: next.config.ts). A
      // page the browser itself loads ahead (Sec-Purpose) is renewed for: it is
      // the page shown when the visitor goes there.
      source: "/((?!_next/|art/|fonts/).*)",
      missing: [{ type: "header", key: "next-router-prefetch" }],
    },
  ],
};
