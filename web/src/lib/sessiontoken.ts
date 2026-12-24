import "server-only";

import { cookies, headers } from "next/headers";

import { onHttps, pickSession } from "./sessioncookies";

/** This request's access token, for a page or a route that reads `next/headers`. */
export async function accessToken(): Promise<string | undefined> {
  const [jar, sent] = await Promise.all([cookies(), headers()]);
  return pickSession((name) => jar.get(name)?.value, onHttps(sent)).access ?? undefined;
}
