import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The client/server secret boundary for M7-02 (ADR-0007, the ticket's hard
 * constraint): `BLIZZARD_CLIENT_SECRET` must never reach the browser bundle.
 *
 * The wizard's import step is a client component; it may only POST to the
 * server route. So the client half — `components/wizard/WizardModal.tsx` and
 * `lib/wizard/import-character.ts` — must NOT construct the `BlizzardClient`,
 * read the secret env var, or load the server env. A *type-only* import of
 * `BlizzardRegion` is fine (erased at compile time, never in the bundle).
 *
 * The server half — the route, its handler and the env loader — is where the
 * client and the secret live; this test also asserts that, so the boundary is
 * real, not vacuous.
 */

const WEB_ROOT = path.resolve(import.meta.dirname, "..", "..");

function read(rel: string): string {
  return readFileSync(path.join(WEB_ROOT, rel), "utf8");
}

const CLIENT_FILES = ["components/wizard/WizardModal.tsx", "lib/wizard/import-character.ts"];

describe("Blizzard secret never reaches client code", () => {
  for (const rel of CLIENT_FILES) {
    it(`${rel} does not read the secret or the server env`, () => {
      const source = read(rel);
      expect(source, "secret env var").not.toContain("BLIZZARD_CLIENT_SECRET");
      expect(source, "server env loader").not.toContain("loadBlizzardEnv");
      // No value import of the client or the handler (types are erased).
      expect(source, "server handler import").not.toContain("import-handler");
      expect(source, "process.env").not.toMatch(/process\.env/);
    });

    it(`${rel} imports @gse/wow-data/blizzard only as a type, never as a value`, () => {
      const source = read(rel);
      // Only real import STATEMENTS (anchored to line start) count — a mention
      // of the path in a comment is not a bundled import.
      const blizzardImports = [
        ...source.matchAll(
          /^import\s+(type\s+)?\{[^}]*\}\s+from\s+["']@gse\/wow-data\/blizzard["']/gm,
        ),
      ];
      for (const match of blizzardImports) {
        expect(match[1], `value import of @gse/wow-data/blizzard in ${rel}`).toBeDefined();
      }
      // And the runtime BlizzardClient class is never constructed in client code.
      expect(source).not.toMatch(/\bnew\s+BlizzardClient\b/);
    });
  }

  it("the server route is where the secret and the client actually live", () => {
    const env = read("lib/character/env.ts");
    expect(env).toContain("BLIZZARD_CLIENT_SECRET");
    const handler = read("lib/character/import-handler.ts");
    expect(handler).toContain("@gse/wow-data/blizzard");
    expect(handler).toContain("loadBlizzardEnv");
    // The env loader is server-only: it refuses to run in a browser.
    expect(env).toMatch(/typeof window/);
  });
});
