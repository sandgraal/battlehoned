import { cookies } from "next/headers";

import { Home, type Visitor } from "@/components/Home";
import { computerSends } from "@/lib/connected";
import { supabaseConfig } from "@/lib/data";
import { ACCESS_COOKIE, playerSession, type AuthClient } from "@/lib/player";

export const dynamic = "force-dynamic";

/**
 * `/` for a visitor with a session cookie (proxy.ts rewrites to here), so the
 * signed-out page stays static and a signed-in player never sees it first
 * (M31-16). Sent `private, no-store`.
 */
export default async function SignedInHomePage() {
  return <Home visitor={await visitor()} />;
}

/** Null for no session, a refused one, or one that could not be checked. */
async function visitor(): Promise<Visitor | null> {
  const config = supabaseConfig(process.env);
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!config || !token) return null;
  try {
    if (!(await playerSession<AuthClient>(config, { accessToken: () => Promise.resolve(token) }))) return null;
  } catch {
    return null;
  }
  return { connected: await computerSends(config, token) };
}
