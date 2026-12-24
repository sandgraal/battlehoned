import { getCharacterReports } from "./reportstore";
import type { CharBindsReport } from "@/generated/reports";

/**
 * The synced `char binds` report: the keys the game held at the lab-addon's
 * last save, the defaults its bindings file leaves out among them. Null when
 * it is not synced or cannot be read.
 */
export async function gameKeys(characterId: string): Promise<CharBindsReport | null> {
  const got = await getCharacterReports(characterId, ["char binds"], {
    checks: { "char binds": (body: Record<string, unknown>) => Array.isArray(body.keys) },
  });
  return got.kind === "ok" ? (got.reports["char binds"].report ?? null) : null;
}
