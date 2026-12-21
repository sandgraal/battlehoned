import prettier from "eslint-config-prettier";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

import { baseConfig, webRestrictedImports } from "./base.js";

/**
 * Flat config for `apps/web`.
 *
 * `eslint-config-next` 16 ships real flat configs (`core-web-vitals` and
 * `typescript` are both `Linter.Config[]`), so no FlatCompat bridge is needed
 * — and the eslintrc bridge in fact crashes on the plugin graph these pull in.
 *
 * `eslint-config-prettier` goes last so formatting is Prettier's job alone.
 */
export const nextConfig = [
  ...baseConfig,
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    // Web layers the pre-M6 `@supabase/*` ban on top of the base import bans.
    // A single `no-restricted-imports` entry replaces (never merges) the base
    // one for these files, so `webRestrictedImports` carries the ADR-0011
    // library bans forward alongside the Supabase ban (M2-01).
    rules: {
      "no-restricted-imports": ["error", webRestrictedImports],
    },
  },
  prettier,
  {
    ignores: [".next/**", "playwright-report/**", "test-results/**"],
  },
];

export default nextConfig;
