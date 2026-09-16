/**
 * Secret / token / PII guard for the committed Blizzard fixtures (M7-01).
 *
 * The client secret and the OAuth access token must NEVER reach a committed
 * file, and the recorded character must carry no personal identity. This scans
 * every file under `fixtures/blizzard/` for token- and secret-shaped strings
 * and for the personal identifiers the recorder is meant to strip. It is the
 * in-repo backstop; the gitleaks CI check is the second, independent line.
 *
 * When the credentials are present in the environment (a local run with the
 * gitignored `.env` loaded), it additionally asserts their literal absence.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const FIXTURES = join(import.meta.dirname, "..", "fixtures", "blizzard");

function fixtureFiles(): string[] {
  return readdirSync(FIXTURES)
    .filter((f) => f.endsWith(".json"))
    .map((f) => join(FIXTURES, f));
}

const files = fixtureFiles();

describe("committed Blizzard fixtures carry no secret or token", () => {
  it("has fixtures to scan", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    const raw = readFileSync(file, "utf8");
    const name = file.split("/").slice(-1)[0];

    it(`${name}: no access token value`, () => {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if ("access_token" in parsed) {
        expect(parsed.access_token).toBe("<REDACTED>");
      }
      // No `Bearer <token>` / `Basic <creds>` authorization strings anywhere.
      expect(raw).not.toMatch(/Bearer\s+\S/i);
      expect(raw).not.toMatch(/Basic\s+[A-Za-z0-9+/=]{8,}/);
      expect(raw.toLowerCase()).not.toContain("client_secret");
    });

    it(`${name}: no token- or secret-shaped strings`, () => {
      // Redact placeholders are exempt; scan the rest of the text.
      const scrubbed = raw.replace(/<REDACTED>/g, "");
      // Blizzard client id/secret are 32 hex chars; OAuth `sub` is 32 hex too.
      expect(scrubbed).not.toMatch(/\b[a-f0-9]{32}\b/i);
      // An access token is a long opaque run of token characters.
      expect(scrubbed).not.toMatch(/\b[A-Za-z0-9_-]{40,}\b/);
    });

    it(`${name}: no personal character identity`, () => {
      const lower = raw.toLowerCase();
      // The recorder replaces these with neutral placeholders; the real values
      // (from the capture) must not survive.
      expect(lower).not.toContain("dcanew");
      expect(lower).not.toContain("illidan");
      // Guild block and last-login timestamp are dropped entirely.
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      expect("guild" in parsed).toBe(false);
      expect("last_login_timestamp" in parsed).toBe(false);
    });
  }

  it("does not contain the live credentials when they are present in env", () => {
    const id = process.env.BLIZZARD_CLIENT_ID;
    const secret = process.env.BLIZZARD_CLIENT_SECRET;
    if (!id && !secret) return; // CI has no .env — the pattern scan above covers it.
    for (const file of files) {
      const raw = readFileSync(file, "utf8");
      if (id) expect(raw).not.toContain(id);
      if (secret) expect(raw).not.toContain(secret);
    }
  });
});
