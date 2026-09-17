/**
 * Replay tests for the Blizzard character-import client (M7-01).
 *
 * Every request is served from the committed, anonymized fixtures under
 * `fixtures/blizzard/` through an injected `fetch`. NOTHING here touches the
 * network (ADR-0009): the replay `fetch` throws on any URL it does not
 * recognise, so an accidental live call fails the suite loudly. The fixtures
 * were captured once with `scripts/record-blizzard-fixtures.ts` (see its
 * header for the re-record command).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  BlizzardClient,
  type BlizzardRegion,
  extractActiveLoadout,
  type FetchLike,
  OAUTH_TOKEN_URL,
} from "@gse/wow-data/blizzard";
import { describe, expect, it } from "vitest";

const FIXTURES = join(import.meta.dirname, "..", "fixtures", "blizzard");

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));
}

const tokenResponse = fixture("token-response.json");
const profileSummary = fixture("character-profile-summary.json") as Record<string, unknown>;
const specializations = fixture("character-specializations.json") as Record<string, unknown>;

interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

/**
 * A replay `fetch` backed by the committed fixtures. It records each call so a
 * test can assert the OAuth flow and namespace, and it THROWS on any
 * unrecognised URL — proving no live call is ever attempted.
 */
function makeReplayFetch(overrides?: {
  status?: number;
  profileBody?: unknown;
  specStatus?: number;
  specBody?: unknown;
}): {
  fetch: FetchLike;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({
      url,
      method: init?.method ?? "GET",
      headers: init?.headers ?? {},
      body: init?.body,
    });
    const respond = (status: number, body: unknown) => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
      text: async () => JSON.stringify(body),
    });
    if (url.startsWith(OAUTH_TOKEN_URL)) {
      return respond(200, tokenResponse);
    }
    // The specializations endpoint lives under the character path with a
    // `/specializations` suffix — match it before the general profile route.
    if (url.includes("/specializations")) {
      return respond(overrides?.specStatus ?? 200, overrides?.specBody ?? specializations);
    }
    if (url.includes("/profile/wow/character/")) {
      const status = overrides?.status ?? 200;
      return respond(status, overrides?.profileBody ?? profileSummary);
    }
    throw new Error(`Unexpected (live?) request in test: ${url}`);
  };
  return { fetch: fetchImpl, calls };
}

function makeClient(
  region: BlizzardRegion = "us",
  overrides?: { status?: number; profileBody?: unknown; specStatus?: number; specBody?: unknown },
): { client: BlizzardClient; calls: RecordedCall[] } {
  const { fetch, calls } = makeReplayFetch(overrides);
  const client = new BlizzardClient({
    clientId: "test-client-id",
    clientSecret: "test-client-secret",
    region,
    fetch,
  });
  return { client, calls };
}

describe("BlizzardClient OAuth client-credentials flow", () => {
  it("POSTs client-credentials with HTTP Basic auth to the token endpoint", async () => {
    const { client, calls } = makeClient();
    await client.getAccessToken();
    const tokenCall = calls.find((c) => c.url.startsWith(OAUTH_TOKEN_URL));
    expect(tokenCall).toBeDefined();
    expect(tokenCall?.method).toBe("POST");
    expect(tokenCall?.body).toBe("grant_type=client_credentials");
    // Basic <base64(id:secret)>, never the raw secret.
    const auth = tokenCall?.headers["Authorization"] ?? "";
    expect(auth.startsWith("Basic ")).toBe(true);
    expect(auth).toBe(
      `Basic ${Buffer.from("test-client-id:test-client-secret").toString("base64")}`,
    );
  });

  it("caches the token across calls (one token request for two imports)", async () => {
    const { client, calls } = makeClient();
    await client.importCharacter("test-realm", "Adventurer");
    await client.importCharacter("test-realm", "Adventurer");
    const tokenCalls = calls.filter((c) => c.url.startsWith(OAUTH_TOKEN_URL));
    expect(tokenCalls).toHaveLength(1);
  });

  it("refreshes the token once it has expired", async () => {
    const { fetch, calls } = makeReplayFetch();
    let clock = 0;
    const client = new BlizzardClient({
      clientId: "id",
      clientSecret: "secret",
      region: "us",
      fetch,
      now: () => clock,
    });
    await client.getAccessToken();
    // expires_in 86399s, minus the 60s early-refresh margin.
    clock = 86_399_000;
    await client.getAccessToken();
    const tokenCalls = calls.filter((c) => c.url.startsWith(OAUTH_TOKEN_URL));
    expect(tokenCalls.length).toBe(2);
  });
});

describe("BlizzardClient character import", () => {
  it("pre-fills level / class / active spec from the profile summary", async () => {
    const { client } = makeClient();
    const imported = await client.importCharacter("test-realm", "Adventurer");
    expect(imported).toEqual({
      region: "us",
      realmSlug: "test-realm",
      level: 90,
      class: { id: 1, name: "Warrior" },
      spec: { id: 73, name: "Protection" },
    });
  });

  it("sends the profile namespace and a Bearer token, and lower-cases the path", async () => {
    const { client, calls } = makeClient("eu");
    await client.importCharacter("Test-Realm", "Adventurer");
    const profileCall = calls.find((c) => c.url.includes("/profile/wow/character/"));
    expect(profileCall?.url).toContain("https://eu.api.blizzard.com");
    expect(profileCall?.url).toContain("/profile/wow/character/test-realm/adventurer");
    expect(profileCall?.url).toContain("namespace=profile-eu");
    expect(profileCall?.headers["Authorization"]).toMatch(/^Bearer /);
  });

  it("makes no request other than the token exchange and the profile fetch", async () => {
    const { client, calls } = makeClient();
    await client.importCharacter("test-realm", "Adventurer");
    for (const c of calls) {
      const isToken = c.url.startsWith(OAUTH_TOKEN_URL);
      const isProfile = c.url.includes("/profile/wow/character/");
      expect(isToken || isProfile).toBe(true);
    }
  });

  it("throws BlizzardApiError with status but no secret/token on an API error", async () => {
    const { client } = makeClient("us", { status: 404 });
    await expect(client.importCharacter("test-realm", "Ghost")).rejects.toMatchObject({
      name: "BlizzardApiError",
      status: 404,
    });
    try {
      await client.importCharacter("test-realm", "Ghost");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      expect(msg).not.toContain("test-client-secret");
      expect(msg).not.toContain("Bearer");
    }
  });

  it("rejects a profile summary missing level / class / spec (untrusted input)", async () => {
    const { client } = makeClient("us", { profileBody: { level: 90 } });
    await expect(client.importCharacter("test-realm", "Adventurer")).rejects.toThrow(
      /missing level \/ class \/ active spec/,
    );
  });
});

describe("BlizzardClient talent loadout (M7-04)", () => {
  it("reads the active loadout's class/spec/hero talent spell ids from the fixture", async () => {
    const { client } = makeClient();
    const loadout = await client.importCharacterLoadout("test-realm", "Adventurer");
    expect(loadout.specId).toBe(73);
    // Class (23922, 107574, 46968) + spec (20243, 228920) + hero (436358),
    // deduped and sorted; the INACTIVE loadout's Bladestorm (227847) is excluded.
    expect(loadout.talentSpellIds).toEqual([20243, 23922, 46968, 107574, 228920, 436358]);
    expect(loadout.talentSpellIds).not.toContain(227847);
  });

  it("sends the profile namespace and Bearer token to the specializations endpoint", async () => {
    const { client, calls } = makeClient("eu");
    await client.importCharacterLoadout("Test-Realm", "Adventurer");
    const specCall = calls.find((c) => c.url.includes("/specializations"));
    expect(specCall?.url).toContain("https://eu.api.blizzard.com");
    expect(specCall?.url).toContain("/profile/wow/character/test-realm/adventurer/specializations");
    expect(specCall?.url).toContain("namespace=profile-eu");
    expect(specCall?.headers["Authorization"]).toMatch(/^Bearer /);
  });

  it("throws BlizzardApiError (no secret) when the specializations endpoint errors", async () => {
    const { client } = makeClient("us", { specStatus: 404 });
    await expect(client.importCharacterLoadout("test-realm", "Ghost")).rejects.toMatchObject({
      name: "BlizzardApiError",
      status: 404,
    });
  });

  it("extractActiveLoadout falls back to an empty loadout on an absent/unsupported shape", () => {
    // No specializations at all (a profile predating talent trees).
    expect(extractActiveLoadout({})).toEqual({ specId: 0, talentSpellIds: [] });
    // Active spec named, but the entry carries no loadouts.
    expect(
      extractActiveLoadout({
        active_specialization: { id: 70, name: "Retribution" },
        specializations: [{ specialization: { id: 70, name: "Retribution" }, loadouts: [] }],
      }),
    ).toEqual({ specId: 70, talentSpellIds: [] });
    // A loadout with no active flag falls back to the first loadout.
    expect(
      extractActiveLoadout({
        active_specialization: { id: 70, name: "Retribution" },
        specializations: [
          {
            specialization: { id: 70, name: "Retribution" },
            loadouts: [
              {
                selected_spec_talents: [
                  { tooltip: { spell_tooltip: { spell: { id: 999, name: "X" } } } },
                ],
              },
            ],
          },
        ],
      }),
    ).toEqual({ specId: 70, talentSpellIds: [999] });
  });

  it("extractActiveLoadout ignores malformed talent entries without throwing", () => {
    const loadout = extractActiveLoadout({
      active_specialization: { id: 70, name: "Retribution" },
      specializations: [
        {
          specialization: { id: 70, name: "Retribution" },
          loadouts: [
            {
              is_active_loadout: true,
              selected_class_talents: [
                { tooltip: { spell_tooltip: { spell: { id: 111, name: "Ok" } } } },
                { tooltip: {} }, // missing spell — skipped, not a throw
                {} as never, // missing tooltip — skipped
              ],
            },
          ],
        },
      ],
    });
    expect(loadout).toEqual({ specId: 70, talentSpellIds: [111] });
  });
});

describe("BlizzardClient guards", () => {
  it("refuses to construct without credentials", () => {
    expect(
      () => new BlizzardClient({ clientId: "", clientSecret: "x", fetch: makeReplayFetch().fetch }),
    ).toThrow(/requires clientId and clientSecret/);
  });

  it("rejects the out-of-scope China region", () => {
    expect(
      () =>
        new BlizzardClient({
          clientId: "id",
          clientSecret: "secret",
          region: "cn" as BlizzardRegion,
          fetch: makeReplayFetch().fetch,
        }),
    ).toThrow(/out of scope/);
  });
});
