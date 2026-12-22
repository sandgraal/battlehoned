import { NextResponse, type NextRequest } from "next/server";

import { oldHostTarget } from "@/lib/oldhost";

/** Sends page visitors from the old address to the new one, when switched on (lib/oldhost.ts). */
export function proxy(request: NextRequest): NextResponse {
  const target = oldHostTarget(process.env, {
    method: request.method,
    host: request.headers.get("host"),
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    authorization: request.headers.get("authorization"),
  });
  // 307: the move can be switched off again, and a browser keeps no memory of it.
  return target ? NextResponse.redirect(target, 307) : NextResponse.next();
}

export const config = {
  // Not run for the API, the files the pages load, or the images in public/.
  matcher: ["/((?!api/|_next/|art/|fonts/).*)"],
};
