import { NextResponse, type NextRequest } from "next/server";

import { oldHostTarget } from "@/lib/oldhost";
import { ownOrigin } from "@/lib/origin";
import { renewSession } from "@/lib/renew";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  clearedCookies,
  expiresAt,
  sessionCookies,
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
  const access = request.cookies.get(ACCESS_COOKIE)?.value;
  const refresh = request.cookies.get(REFRESH_COOKIE)?.value;
  const path = request.nextUrl.pathname;
  const config = supabaseConfig(process.env);
  if (!refresh || !config || NO_SESSION.test(path)) return { set: [] };
  const left = access ? (expiresAt(access) ?? 0) - Date.now() : 0;
  if (left > SOON_MS) return { set: [] };

  const header = request.headers.get("cookie");
  const secure = ownOrigin(process.env, request.headers)?.startsWith("https://") ?? true;
  const renewed = await renewSession(config, refresh, request.headers);
  switch (renewed.kind) {
    case "renewed":
      return {
        forward: withSession(header, renewed.accessToken, renewed.refreshToken),
        set: ENDS_SESSION.includes(path) ? [] : sessionCookies(renewed, renewed.left, secure),
      };
    case "ended":
      return { forward: withSession(header, null, null), set: clearedCookies(secure) };
    case "unavailable":
      // Signed out for this request only, unless the old token still has a moment.
      return { forward: withSession(header, left > 0 ? (access ?? null) : null, refresh), set: [] };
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
  if (request.nextUrl.pathname === "/" && (request.cookies.has(ACCESS_COOKIE) || request.cookies.has(REFRESH_COOKIE))) {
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
