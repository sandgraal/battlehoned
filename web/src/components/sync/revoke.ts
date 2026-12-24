/**
 * Removing one of the player's computers (M26-39): the row in `devices` is
 * deleted under the player's own session, and row-level security
 * (`devices_delete_own`) lets them delete only their own. With the row gone
 * its token is refused at the next send, and it no longer counts as a device.
 * Server-only.
 */

import "server-only";

import { playerClient } from "@/lib/account";
import { ACCESS_COOKIE } from "@/lib/authRoutes";
import { cookieValue } from "@/lib/bnetauth";
import { supabaseConfig, type SupabaseConfig } from "@/lib/data";
import { ownOrigin } from "@/lib/origin";

import { isDeviceId } from "./rows";

const TOKEN = /^[A-Za-z0-9._-]{8,4096}$/;

export interface RevokeClient {
  auth: { getUser(token: string): PromiseLike<{ error: unknown }> };
  from(table: "devices"): {
    delete(): {
      eq(column: "id", value: string): { select(columns: "id"): PromiseLike<{ data: unknown[] | null; error: unknown }> };
    };
  };
}

export interface RevokeDeps {
  env?: Record<string, string | undefined>;
  client?: (config: SupabaseConfig, token: string) => RevokeClient;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}

async function namedDevice(request: Request): Promise<string | null> {
  try {
    const body: unknown = await request.json();
    const id = typeof body === "object" && body !== null ? (body as Record<string, unknown>).id : null;
    return isDeviceId(id) ? id : null;
  } catch {
    return null;
  }
}

/** POST `{"id": "<device uuid>"}` from this site's own origin. */
export async function handleRevoke(request: Request, deps: RevokeDeps = {}): Promise<Response> {
  const env = deps.env ?? process.env;
  const origin = ownOrigin(env, request.headers);
  const config = supabaseConfig(env);
  if (!origin || !config) return json(503, { error: "not-configured" });
  if (request.headers.get("origin") !== origin) return json(403, { error: "forbidden" });
  const token = cookieValue(request.headers.get("cookie"), ACCESS_COOKIE);
  if (!token || !TOKEN.test(token)) return json(401, { error: "signed-out" });
  const id = await namedDevice(request);
  if (id === null) return json(400, { error: "bad-request" });
  const make =
    deps.client ??
    ((c: SupabaseConfig, t: string) => {
      const made: unknown = playerClient(c, t);
      return made as RevokeClient;
    });
  try {
    const db = make(config, token);
    if ((await db.auth.getUser(token)).error) return json(401, { error: "signed-out" });
    const gone = await db.from("devices").delete().eq("id", id).select("id");
    if (gone.error) return json(502, { error: "unavailable" });
    // Row-level security hides another player's row: it reads as not found.
    return (gone.data?.length ?? 0) > 0 ? json(200, { removed: true }) : json(404, { error: "not-found" });
  } catch {
    return json(502, { error: "unavailable" });
  }
}
