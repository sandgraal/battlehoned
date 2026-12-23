/**
 * The two public values `battlehoned sync config` takes (M26-35): `--url` is the
 * Supabase project's address, not this site's, because the program calls
 * `<url>/rest/v1/rpc/...` itself; `--key` is the publishable key.
 *
 * The rules mirror `check_url` and `check_key` in `battlehoned/sync.py`, so
 * the page never offers a command the program refuses, and never prints a
 * secret key set where the publishable one belongs.
 */

import type { SupabaseConfig } from "./data";

export interface CompanionSite {
  url: string;
  key: string;
}

const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;
const PUBLISHABLE = /^sb_publishable_[A-Za-z0-9_-]{8,200}$/;
const JWT = /^[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{10,2000}$/;

function isAnonJwt(key: string): boolean {
  if (!JWT.test(key)) return false;
  try {
    const body: unknown = JSON.parse(Buffer.from(key.split(".")[1] ?? "", "base64url").toString("utf-8"));
    return typeof body === "object" && body !== null && (body as Record<string, unknown>).role === "anon";
  } catch {
    return false;
  }
}

export function companionSite(config: SupabaseConfig): CompanionSite | null {
  let url: URL;
  try {
    url = new URL(config.url);
  } catch {
    return null;
  }
  const plain =
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    url.pathname === "/" &&
    !url.search &&
    !url.hash &&
    HOST.test(url.hostname);
  if (!plain) return null;
  const key = config.publishableKey;
  return PUBLISHABLE.test(key) || isAnonJwt(key) ? { url: `https://${url.hostname}`, key } : null;
}
