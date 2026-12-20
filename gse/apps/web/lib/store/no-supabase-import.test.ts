/**
 * Proof that the pre-M6 `@supabase/*` import ban fires under `apps/web`
 * (M2-01 acceptance). The rule shipped by `@gse/eslint-config/next` is built
 * from `webRestrictedImports`; this exercises that exact options object through
 * ESLint's Node API so the ban is covered by `pnpm test`, not just by eyeballing
 * `pnpm lint` output.
 */
import { SUPABASE_IMPORT_MESSAGE, webRestrictedImports } from "@gse/eslint-config/base";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

function linter(): ESLint {
  return new ESLint({
    overrideConfigFile: true,
    overrideConfig: [
      {
        languageOptions: { ecmaVersion: 2023, sourceType: "module" },
        rules: { "no-restricted-imports": ["error", webRestrictedImports] },
      },
    ],
  });
}

async function lint(code: string): Promise<ESLint.LintResult> {
  const [result] = await linter().lintText(code, { filePath: "probe.js" });
  return result!;
}

describe("apps/web @supabase/* import ban", () => {
  it("fires on a direct @supabase import", async () => {
    const result = await lint('import { createClient } from "@supabase/supabase-js";\n');
    expect(result.errorCount).toBe(1);
    const [message] = result.messages;
    expect(message?.ruleId).toBe("no-restricted-imports");
    expect(message?.message).toContain(SUPABASE_IMPORT_MESSAGE);
  });

  it("fires on a @supabase subpath import", async () => {
    const result = await lint('import { createServerClient } from "@supabase/ssr";\n');
    expect(result.errorCount).toBe(1);
    expect(result.messages[0]?.ruleId).toBe("no-restricted-imports");
  });

  it("still bans the ADR-0011 deep-merge libraries (extends, not replaces)", async () => {
    const result = await lint('import merge from "lodash.merge";\n');
    expect(result.errorCount).toBe(1);
    expect(result.messages[0]?.ruleId).toBe("no-restricted-imports");
  });

  it("allows the local-first stack (@gse/core, dexie, zod)", async () => {
    const result = await lint(
      [
        'import { contentHash } from "@gse/core";',
        'import Dexie from "dexie";',
        'import { z } from "zod";',
        "export const used = [contentHash, Dexie, z];",
        "",
      ].join("\n"),
    );
    expect(result.errorCount).toBe(0);
  });
});
