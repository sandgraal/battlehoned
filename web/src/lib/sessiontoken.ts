import "server-only";

import { cookies } from "next/headers";

import { pickSession } from "./sessioncookies";

/** This request's access token, for a page or a route that reads `next/headers`. */
export async function accessToken(): Promise<string | undefined> {
  const jar = await cookies();
  return pickSession((name) => jar.get(name)?.value).access ?? undefined;
}
