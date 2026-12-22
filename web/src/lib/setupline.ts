/**
 * The one line `battlehoned sync setup` takes (M28-10, ADR-0050 amendment of
 * 2026-12-15): `wls1.` and the unpadded base64url of the site's address, its
 * publishable key, a login code and this web app's own origin (where
 * `battlehoned` sends a player who asks for the site; it sends nothing there), one
 * per line. The same format is parsed
 * by `parse_setup_line` in `battlehoned/sync.py`. Only letters, digits, `.`,
 * `-` and `_`, so no shell reads anything into it. `site` comes from
 * `companionSite`, which never passes a secret or service key on.
 */

import type { CompanionSite } from "./companion";

const CODE = /^wli_[0-9a-f]{64}$/;
// What `check_url` in `battlehoned/sync.py` takes: https and a host name only.
const ORIGIN = /^https:\/\/(?=[^/]{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;

export function setupLine(site: CompanionSite, code: string, web: string | null): string | null {
  if (!CODE.test(code)) return null;
  // An origin battlehoned would refuse (http, a port) is left out, not sent broken.
  const fields = [site.url, site.key, code, ...(web !== null && ORIGIN.test(web) ? [web] : [])];
  const packed = btoa(fields.join("\n"));
  return `wls1.${packed.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")}`;
}
