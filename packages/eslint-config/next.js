import prettier from "eslint-config-prettier";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

import { baseConfig } from "./base.js";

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
  prettier,
  {
    ignores: [".next/**", "playwright-report/**", "test-results/**"],
  },
];

export default nextConfig;
