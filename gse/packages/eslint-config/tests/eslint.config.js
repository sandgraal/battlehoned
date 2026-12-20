import tseslint from "typescript-eslint";

import { modelSafetyRules } from "../base.js";

/**
 * Standalone config that exercises ONLY the ADR-0011 model-safety guardrails
 * (`modelSafetyRules` from ../base.js) against the fixtures in this directory.
 *
 * It deliberately omits `js.recommended`, the typescript-eslint recommended
 * set, and `no-unused-vars`/`no-undef`, so `pnpm exec eslint` reports exactly
 * the guardrail errors and nothing else — the acceptance criterion counts one
 * error per forbidden pattern. JSX parsing is enabled so the JSX-spread
 * selector can fire on the `.tsx` fixture.
 */
export default [
  {
    files: ["fixtures/**/*.ts", "fixtures/**/*.tsx"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 2023,
        sourceType: "module",
        ecmaFeatures: { jsx: true },
      },
    },
    rules: modelSafetyRules,
  },
];
