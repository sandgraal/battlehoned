import { NextResponse, type NextRequest } from "next/server";

/** The session cookie's name (`ACCESS_COOKIE` in lib/authRoutes); a test keeps the two the same. */
const SESSION_COOKIE = "wl_access";

import { oldHostTarget } from "@/lib/oldhost";

/**
 * Sends page visitors from the old address to the new one, when switched on
 * (lib/oldhost.ts), and draws the home page for a signed-in one.
 */
export function proxy(request: NextRequest): NextResponse {
  const target = oldHostTarget(process.env, {
    method: request.method,
    host: request.headers.get("host"),
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    authorization: request.headers.get("authorization"),
  });
  // 307: the move can be switched off again, and a browser keeps no memory of it.
  if (target) return NextResponse.redirect(target, 307);
  // With a session cookie, `/` is drawn for that visitor under the same address
  // (M31-16). Without one, the static page is served as before.
  if (request.nextUrl.pathname === "/" && request.cookies.has(SESSION_COOKIE)) {
    const signedIn = request.nextUrl.clone();
    signedIn.pathname = "/home-signed-in";
    return NextResponse.rewrite(signedIn);
  }
  return NextResponse.next();
}

export const config = {
  // Not run for the API, the files the pages load, or the images in public/.
  matcher: ["/((?!api/|_next/|art/|fonts/).*)"],
};
