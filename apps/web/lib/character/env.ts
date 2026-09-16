/**
 * Server-only env for the Blizzard character-import route (M7-02).
 *
 * The client-credentials secret must never reach the browser (ADR-0007, the
 * ticket's hard constraint), so this module is the single auditable seam for
 * `BLIZZARD_CLIENT_ID` / `BLIZZARD_CLIENT_SECRET`, mirroring `lib/ai/env.ts`:
 *
 * 1. It is server-only. {@link loadBlizzardEnv} throws if it ever runs in a
 *    browser bundle, so a refactor that pulls it into a client component fails
 *    loudly instead of shipping the secret to the browser.
 * 2. It splits its result. {@link BlizzardConfig} carries only the non-secret
 *    fact `configured` (safe to surface). {@link BlizzardSecrets} carries the
 *    id and secret and is returned separately so it only reaches the code that
 *    constructs the `BlizzardClient` — never a log, never a JSON response.
 *
 * A validation failure never echoes a value: the id/secret are treated as
 * present-or-absent booleans here.
 */

/** Non-secret configuration. Safe to surface (e.g. "import is unavailable"). */
export interface BlizzardConfig {
  /** Whether both `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET` are set. */
  readonly configured: boolean;
}

/** Secret configuration. Never logged, never serialised, never sent to the client. */
export interface BlizzardSecrets {
  readonly clientId?: string;
  readonly clientSecret?: string;
}

/** The full result: non-secret config plus the secrets, kept apart. */
export interface LoadedBlizzardEnv {
  readonly config: BlizzardConfig;
  readonly secrets: BlizzardSecrets;
}

function trimmed(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const t = value.trim();
  return t.length === 0 ? undefined : t;
}

/**
 * Read and split the Blizzard environment. Reads from `source` (defaulting to
 * `process.env`) so tests never touch the real environment.
 *
 * Absent credentials are NOT an error: character import is a convenience
 * (ADR-0007), so an unconfigured deployment simply reports import unavailable
 * and the player fills the wizard in by hand. The route decides what to do
 * with `config.configured`.
 */
export function loadBlizzardEnv(
  source: Record<string, string | undefined> = process.env,
): LoadedBlizzardEnv {
  if (typeof window !== "undefined") {
    throw new Error("loadBlizzardEnv() is server-only and must never run in the browser");
  }

  const clientId = trimmed(source.BLIZZARD_CLIENT_ID);
  const clientSecret = trimmed(source.BLIZZARD_CLIENT_SECRET);

  return {
    config: { configured: clientId !== undefined && clientSecret !== undefined },
    secrets: { clientId, clientSecret },
  };
}
