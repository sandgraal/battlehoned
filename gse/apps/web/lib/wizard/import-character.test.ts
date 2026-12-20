import { describe, expect, it, vi } from "vitest";

import {
  CharacterImportError,
  type CharacterImportResult,
  importCharacterFromBlizzard,
} from "./import-character";

/**
 * The browser half of the import (M7-02): it POSTs to `/api/character/import`
 * and turns the envelope into a prefill or an honest, secret-free error. An
 * injected `fetch` keeps this a pure unit — NO live call.
 */

function jsonResponse(body: CharacterImportResult, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("importCharacterFromBlizzard", () => {
  it("POSTs the request to the server route and returns the prefill", async () => {
    const character = {
      level: 70,
      classId: 2,
      specId: 70,
      className: "Paladin",
      specName: "Retribution",
    };
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse({ ok: true, character }));
    const result = await importCharacterFromBlizzard(
      { region: "us", realm: "Area 52", name: "Adventurer" },
      fetchImpl,
    );
    expect(result).toEqual(character);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/character/import");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual({
      region: "us",
      realm: "Area 52",
      name: "Adventurer",
    });
  });

  it("throws the server's honest message on a failure envelope", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ ok: false, error: "We couldn’t find that character." }, 404),
    );
    await expect(
      importCharacterFromBlizzard(
        { region: "eu", realm: "Silvermoon", name: "Ghost" },
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toThrow(CharacterImportError);
    await expect(
      importCharacterFromBlizzard(
        { region: "eu", realm: "Silvermoon", name: "Ghost" },
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toThrow(/couldn.t find that character/i);
  });

  it("turns a network failure into an honest message, not a crash", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("network down");
    });
    await expect(
      importCharacterFromBlizzard(
        { region: "us", realm: "Area 52", name: "Adventurer" },
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toThrow(/could not reach the import service/i);
  });
});
