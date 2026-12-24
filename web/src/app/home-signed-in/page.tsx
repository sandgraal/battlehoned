import { Home } from "@/components/Home";
import { Yours } from "@/components/home/Yours";
import { homeSession } from "@/lib/home";

import "../c/character.css";
import "../readiness.css";
import "./home.css";

export const dynamic = "force-dynamic";

interface Props {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * `/` for a visitor with a session cookie (proxy.ts rewrites to here), so the
 * signed-out page stays static and a signed-in player never sees it first
 * (M31-16). Signed in, it opens on the player's own things (M31-17); `?c=`
 * names which of their characters. Sent `private, no-store`.
 */
export default async function SignedInHomePage({ searchParams }: Props) {
  const session = await homeSession();
  if (!session) return <Home />;
  const { c } = (await searchParams) ?? {};
  return <Yours session={session} asked={typeof c === "string" ? c : null} />;
}
