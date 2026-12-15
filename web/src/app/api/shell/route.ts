import { cookies } from "next/headers";

import { ACCESS_COOKIE } from "@/lib/authRoutes";
import { supabaseConfig } from "@/lib/data";
import { SIGNED_OUT } from "@/lib/nav";
import { readShellState } from "@/lib/shellstate";

export const dynamic = "force-dynamic";

/** The signed-in player's characters for the header's picker; `private, no-store` (lib/headers). */
export async function GET(): Promise<Response> {
  const config = supabaseConfig(process.env);
  const state = config ? await readShellState(config, (await cookies()).get(ACCESS_COOKIE)?.value) : SIGNED_OUT;
  return Response.json(state, { headers: { "Cache-Control": "private, no-store" } });
}
