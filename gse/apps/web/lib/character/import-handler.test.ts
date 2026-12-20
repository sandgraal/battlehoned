import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  BlizzardClient,
  type BlizzardRegion,
  type FetchLike,
  OAUTH_TOKEN_URL,
} from "@gse/wow-data/blizzard";
import { describe, expect, it } from "vitest";

import { createCharacterImportHandler, toPrefill } from "./import-handler";

import type { CharacterImportResult } from "@/lib/wizard/import-character";

/**
 * M7-02 acceptance for the server route, replayed against the committed
 * Blizzard fixtures — NO live call (ADR-0009). The fixtures live in
 * `@gse/wow-data` (the M7-01 client owns them); this suite drives the same
 * replay `fetch` through the route handler, which maps the imported class/spec
 * id to `@gse/wow-data`'s identity table and returns only level/class/spec.
 *
 * The secret boundary is proved two ways: the static scan in
 * `secret-boundary.test.ts`, and here — an error path never echoes a token or
 * secret into the response body.
 */

const FIXTURES = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "packages",
  "wow-data",
  "fixtures",
  "blizzard",
);

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));
}

const tokenResponse = fixture("token-response.json");
const profileSummary = fixture("character-profile-summary.json") as Record<string, unknown>;
const specializations = fixture("character-specializations.json") as Record<string, unknown>;

/** A replay `fetch` that THROWS on any URL it does not recognise (no live call). */
function makeReplayFetch(overrides?: {
  status?: number;
  profileBody?: unknown;
  specStatus?: number;
  specBody?: unknown;
}): FetchLike {
  return async (url) => {
    const respond = (status: number, body: unknown) => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
      text: async () => JSON.stringify(body),
    });
    if (url.startsWith(OAUTH_TOKEN_URL)) return respond(200, tokenResponse);
    if (url.includes("/specializations")) {
      return respond(overrides?.specStatus ?? 200, overrides?.specBody ?? specializations);
    }
    if (url.includes("/profile/wow/character/")) {
      return respond(overrides?.status ?? 200, overrides?.profileBody ?? profileSummary);
    }
    throw new Error(`Unexpected (live?) request in test: ${url}`);
  };
}

/** A handler backed by the replay client — env carries a fake secret it never uses. */
function makeHandler(overrides?: {
  status?: number;
  profileBody?: unknown;
  specStatus?: number;
  specBody?: unknown;
}) {
  return createCharacterImportHandler({
    env: { BLIZZARD_CLIENT_ID: "test-id", BLIZZARD_CLIENT_SECRET: "test-secret" },
    makeClient: ({ region }) =>
      new BlizzardClient({
        clientId: "test-id",
        clientSecret: "test-secret",
        region: region as BlizzardRegion,
        fetch: makeReplayFetch(overrides),
      }),
  });
}

function request(body: unknown): Request {
  return new Request("http://localhost/api/character/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function payload(response: Response): Promise<CharacterImportResult> {
  return (await response.json()) as CharacterImportResult;
}

describe("toPrefill maps through @gse/wow-data, not a hardcoded table", () => {
  it("maps a known spec id to its class and names from the identity table", () => {
    const prefill = toPrefill({
      region: "us",
      realmSlug: "test-realm",
      level: 70,
      class: { id: 99, name: "Wrong From Blizzard" },
      spec: { id: 70, name: "Retribution" },
    });
    // Spec 70 is Retribution Paladin (class 2) in `specs.ts`; the table wins.
    // No loadout was passed, so talentSpellIds falls back to the spec baseline.
    expect(prefill).toEqual({
      level: 70,
      classId: 2,
      specId: 70,
      className: "Paladin",
      specName: "Retribution",
      talentSpellIds: [],
    });
  });

  it("falls back to Blizzard's ids for a spec the table does not know", () => {
    const prefill = toPrefill({
      region: "us",
      realmSlug: "test-realm",
      level: 80,
      class: { id: 8, name: "Mage" },
      spec: { id: 999999, name: "Chronomancer" },
    });
    expect(prefill.specId).toBe(999999);
    expect(prefill.classId).toBe(8);
    expect(prefill.specName).toBe("Chronomancer");
  });
});

describe("POST /api/character/import (replayed)", () => {
  it("pre-fills level / class / spec from a character", async () => {
    const handler = makeHandler();
    const res = await handler(request({ region: "us", realm: "Test-Realm", name: "Adventurer" }));
    expect(res.status).toBe(200);
    const body = await payload(res);
    expect(body).toEqual({
      ok: true,
      // The fixture is a level-90 Protection Warrior (class 1, spec 73); the
      // spec-73 specializations fixture supplies the active loadout's ids.
      character: {
        level: 90,
        classId: 1,
        specId: 73,
        className: "Warrior",
        specName: "Protection",
        talentSpellIds: [20243, 23922, 46968, 107574, 228920, 436358],
      },
    });
  });

  it("maps a templated spec (Retribution 70) the same way", async () => {
    const handler = makeHandler({
      profileBody: {
        level: 70,
        character_class: { id: 2, name: "Paladin" },
        active_spec: { id: 70, name: "Retribution" },
      },
    });
    const res = await handler(request({ region: "eu", realm: "Silvermoon", name: "Lightbringer" }));
    const body = await payload(res);
    expect(body).toMatchObject({ ok: true, character: { classId: 2, specId: 70, level: 70 } });
  });

  it("returns an honest not-found message on a 404 (wizard is not blocked)", async () => {
    const handler = makeHandler({ status: 404 });
    const res = await handler(request({ region: "us", realm: "test-realm", name: "Ghost" }));
    expect(res.status).toBe(404);
    const body = await payload(res);
    expect(body.ok).toBe(false);
    if (body.ok === false) {
      expect(body.error).toMatch(/couldn.t find that character/i);
      expect(body.error).toMatch(/fill the wizard in/i);
    }
  });

  it("returns an honest message when the profile is missing fields (untrusted input)", async () => {
    const handler = makeHandler({ profileBody: { level: 90 } });
    const res = await handler(request({ region: "us", realm: "test-realm", name: "Adventurer" }));
    expect(res.status).toBe(502);
    const body = await payload(res);
    expect(body.ok).toBe(false);
  });

  it("reports import unavailable (not an error) when credentials are unconfigured", async () => {
    const handler = createCharacterImportHandler({ env: {} });
    const res = await handler(request({ region: "us", realm: "test-realm", name: "Adventurer" }));
    expect(res.status).toBe(503);
    const body = await payload(res);
    expect(body.ok).toBe(false);
    if (body.ok === false) expect(body.error).toMatch(/not configured|unavailable/i);
  });

  it("rejects a request missing region / realm / name with a 400", async () => {
    const handler = makeHandler();
    const res = await handler(request({ region: "us", realm: "", name: "" }));
    expect(res.status).toBe(400);
    expect((await payload(res)).ok).toBe(false);
  });

  it("still returns level/class/spec (talents []) when the loadout endpoint errors", async () => {
    // The specializations call 404s, the profile call succeeds: the import must
    // not be blocked — the loadout is a convenience within the convenience.
    const handler = makeHandler({ specStatus: 404 });
    const res = await handler(request({ region: "us", realm: "test-realm", name: "Adventurer" }));
    expect(res.status).toBe(200);
    const body = await payload(res);
    expect(body.ok).toBe(true);
    if (body.ok) {
      expect(body.character.specId).toBe(73);
      expect(body.character.talentSpellIds).toEqual([]);
    }
  });

  it("falls back to [] when the client has no loadout capability", async () => {
    const handler = createCharacterImportHandler({
      env: { BLIZZARD_CLIENT_ID: "id", BLIZZARD_CLIENT_SECRET: "secret" },
      // A client that only knows how to import level/class/spec.
      makeClient: () => ({
        importCharacter: async () => ({
          region: "us" as const,
          realmSlug: "test-realm",
          level: 70,
          class: { id: 2, name: "Paladin" },
          spec: { id: 70, name: "Retribution" },
        }),
      }),
    });
    const res = await handler(request({ region: "us", realm: "test-realm", name: "Lightbringer" }));
    const body = await payload(res);
    expect(body.ok).toBe(true);
    if (body.ok) expect(body.character.talentSpellIds).toEqual([]);
  });

  it("drops the loadout when it belongs to a different spec than the active one", async () => {
    // The profile is spec 70 (Retribution) but the (default) specializations
    // fixture is spec 73 (Protection) — a mismatch, so talents are dropped.
    const handler = makeHandler({
      profileBody: {
        level: 70,
        character_class: { id: 2, name: "Paladin" },
        active_spec: { id: 70, name: "Retribution" },
      },
    });
    const res = await handler(request({ region: "us", realm: "test-realm", name: "Lightbringer" }));
    const body = await payload(res);
    expect(body.ok).toBe(true);
    if (body.ok) {
      expect(body.character.specId).toBe(70);
      expect(body.character.talentSpellIds).toEqual([]);
    }
  });

  it("never echoes a token or secret from a thrown error into the response", async () => {
    // A hostile client whose error message carries a token/secret must not leak.
    const handler = createCharacterImportHandler({
      env: { BLIZZARD_CLIENT_ID: "id", BLIZZARD_CLIENT_SECRET: "top-secret-value" },
      makeClient: () => ({
        importCharacter: async () => {
          throw new Error("Bearer top-secret-value leaked in a message");
        },
      }),
    });
    const res = await handler(request({ region: "us", realm: "test-realm", name: "Adventurer" }));
    const text = await res.text();
    expect(text).not.toContain("top-secret-value");
    expect(text).not.toContain("Bearer");
  });
});
