/**
 * Blizzard Battle.net API client — character-import CONVENIENCE only (M7-01).
 *
 * ADR-0007: the Blizzard API is a convenience for M7 character import. It
 * pre-fills the wizard's level / spec / class from a character the player
 * names. It is NEVER a source of truth for game data (spells, unlock levels,
 * icons) — that stays DB2-derived in `@gse/wow-data`'s generated `data/`. No
 * M1–M6 feature may depend on this client, and it never resolves "which spells
 * does spec S have at level N".
 *
 * OAuth2 client-credentials flow (docs/DATA_SOURCES.md, "Blizzard Battle.net
 * API"): an app-only bearer token from `https://oauth.battle.net/token`
 * suffices for the named-character Profile endpoints used here (no `wow.profile`
 * scope, no account login). China (`cn`) uses a separate gateway and is out of
 * scope.
 *
 * ## Secrets
 * The client secret and the access token are runtime-only. They are never
 * logged and never written to a fixture: the recorder
 * (`scripts/record-blizzard-fixtures.ts`) strips the `Authorization` header and
 * redacts the token before anything touches disk. Tests replay committed
 * fixtures through an injected `fetch`; they make NO live call (ADR-0009).
 */

/** In-scope regions. `cn` uses a separate gateway and is intentionally excluded. */
export type BlizzardRegion = "us" | "eu" | "kr" | "tw";

const REGIONS: readonly BlizzardRegion[] = ["us", "eu", "kr", "tw"];

/** The single OAuth token host for all in-scope regions (China excluded). */
export const OAUTH_TOKEN_URL = "https://oauth.battle.net/token";

/** Minimal `fetch` shape the client depends on — lets tests inject a replay. */
export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}>;

export interface BlizzardClientOptions {
  clientId: string;
  clientSecret: string;
  /** Defaults to `us`. */
  region?: BlizzardRegion;
  /** Injected for tests (replay) and recording. Defaults to global `fetch`. */
  fetch?: FetchLike;
  /** Injected clock for token-expiry logic. Defaults to `Date.now`. */
  now?: () => number;
}

/**
 * An error from the Blizzard API. Carries the HTTP status and the endpoint
 * path, but never a request/response body from the token endpoint and never
 * any header — so a thrown/logged error can never leak the secret or token.
 */
export class BlizzardApiError extends Error {
  readonly status: number;
  readonly endpoint: string;
  constructor(status: number, endpoint: string) {
    super(`Blizzard API ${status} for ${endpoint}`);
    this.name = "BlizzardApiError";
    this.status = status;
    this.endpoint = endpoint;
  }
}

/** The character shape the M4 wizard pre-fills from (ADR-0007: level/spec/class). */
export interface CharacterImport {
  region: BlizzardRegion;
  realmSlug: string;
  /** Character level (1..cap). */
  level: number;
  class: { id: number; name: string };
  /** Active specialization at last logout. */
  spec: { id: number; name: string };
}

/** Named reference as returned by the Profile API (`{ id, name, ... }`). */
interface NamedRef {
  id?: number;
  name?: string;
}

/** The subset of the Character Profile Summary the wizard consumes. */
interface CharacterProfileSummary {
  level?: number;
  character_class?: NamedRef;
  active_spec?: NamedRef;
}

interface TokenResponse {
  access_token?: string;
  token_type?: string;
  expires_in?: number;
}

function assertRegion(region: BlizzardRegion): void {
  if (!REGIONS.includes(region)) {
    throw new Error(
      `Unsupported Blizzard region "${region}". In scope: ${REGIONS.join(", ")} ` +
        `(cn uses a separate gateway and is out of scope).`,
    );
  }
}

/** Blizzard requires lower-cased realm slug and character name in the path. */
function slug(value: string): string {
  return encodeURIComponent(value.trim().toLowerCase());
}

export class BlizzardClient {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly region: BlizzardRegion;
  private readonly apiHost: string;
  private readonly doFetch: FetchLike;
  private readonly now: () => number;
  private cached: { token: string; expiresAt: number } | null = null;

  constructor(options: BlizzardClientOptions) {
    if (!options.clientId || !options.clientSecret) {
      throw new Error(
        "BlizzardClient requires clientId and clientSecret (from BLIZZARD_CLIENT_ID / " +
          "BLIZZARD_CLIENT_SECRET in the gitignored .env). Refusing to run without them.",
      );
    }
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.region = options.region ?? "us";
    assertRegion(this.region);
    this.apiHost = `https://${this.region}.api.blizzard.com`;
    const injected = options.fetch;
    if (injected) {
      this.doFetch = injected;
    } else if (typeof globalThis.fetch === "function") {
      this.doFetch = globalThis.fetch as unknown as FetchLike;
    } else {
      throw new Error("No fetch available; pass options.fetch.");
    }
    this.now = options.now ?? Date.now;
  }

  /**
   * Obtain (and cache) an app-only bearer token via the client-credentials
   * grant. The secret travels only in the HTTP Basic `Authorization` header of
   * this one request; the returned token is held in memory and never logged.
   */
  async getAccessToken(): Promise<string> {
    const current = this.cached;
    if (current && this.now() < current.expiresAt) {
      return current.token;
    }
    const basic = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString("base64");
    const res = await this.doFetch(OAUTH_TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });
    if (!res.ok) {
      // Status only — never the body, which could echo request context.
      throw new BlizzardApiError(res.status, "oauth/token");
    }
    const data = (await res.json()) as TokenResponse;
    if (!data.access_token || typeof data.access_token !== "string") {
      throw new Error("Blizzard token response missing access_token.");
    }
    const expiresInMs = (typeof data.expires_in === "number" ? data.expires_in : 0) * 1000;
    // Refresh a minute early to avoid using a token that expires mid-flight.
    this.cached = {
      token: data.access_token,
      expiresAt: this.now() + Math.max(0, expiresInMs - 60_000),
    };
    return data.access_token;
  }

  /** GET a Profile/Game-Data endpoint with the bearer token and namespace. */
  private async get(path: string, namespace: string): Promise<unknown> {
    const token = await this.getAccessToken();
    const sep = path.includes("?") ? "&" : "?";
    const url = `${this.apiHost}${path}${sep}namespace=${namespace}&locale=en_US`;
    const res = await this.doFetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new BlizzardApiError(res.status, path);
    }
    return res.json();
  }

  /**
   * Character Profile Summary (level, class, active spec, …). The response is
   * untrusted input: only the fields the wizard consumes are read, and their
   * shape is validated before use.
   */
  async getCharacterProfileSummary(
    realmSlug: string,
    characterName: string,
  ): Promise<CharacterProfileSummary> {
    return (await this.get(
      `/profile/wow/character/${slug(realmSlug)}/${slug(characterName)}`,
      `profile-${this.region}`,
    )) as CharacterProfileSummary;
  }

  /**
   * High-level convenience: the level / class / spec the M4 wizard pre-fills
   * from. Validates the response shape (untrusted input) and throws a clear
   * error rather than returning half-filled data.
   */
  async importCharacter(realmSlug: string, characterName: string): Promise<CharacterImport> {
    const summary = await this.getCharacterProfileSummary(realmSlug, characterName);
    const level = summary.level;
    const cls = summary.character_class;
    const spec = summary.active_spec;
    if (
      typeof level !== "number" ||
      !cls ||
      typeof cls.id !== "number" ||
      typeof cls.name !== "string" ||
      !spec ||
      typeof spec.id !== "number" ||
      typeof spec.name !== "string"
    ) {
      throw new Error(
        "Blizzard character profile missing level / class / active spec — cannot pre-fill the wizard.",
      );
    }
    return {
      region: this.region,
      realmSlug: slug(realmSlug),
      level,
      class: { id: cls.id, name: cls.name },
      spec: { id: spec.id, name: spec.name },
    };
  }
}
