/**
 * The one line `wowlab sync setup` takes (M28-10, ADR-0050 amendment of
 * 2026-12-15): `wls1.` and the unpadded base64url of the site's address, its
 * publishable key and a login code, one per line. The same format is parsed
 * by `parse_setup_line` in `wowlab_core/sync.py`. Only letters, digits, `.`,
 * `-` and `_`, so no shell reads anything into it. `site` comes from
 * `companionSite`, which never passes a secret or service key on.
 */

import type { CompanionSite } from "./companion";

const CODE = /^wli_[0-9a-f]{64}$/;

export function setupLine(site: CompanionSite, code: string): string | null {
  if (!CODE.test(code)) return null;
  const packed = btoa([site.url, site.key, code].join("\n"));
  return `wls1.${packed.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")}`;
}
