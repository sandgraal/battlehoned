import path from "node:path";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The React plugin gives `.tsx` component tests the JSX transform; `.ts`
  // units are unaffected.
  plugins: [react()],
  // Mirror the `@/*` path alias from tsconfig.json so route handlers and
  // components can be unit-tested with the same imports they ship with.
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, ".") },
  },
  test: {
    // Playwright owns `e2e/`; Vitest owns unit tests next to the code.
    // Component tests are `.test.tsx` and opt into jsdom with a
    // `// @vitest-environment jsdom` docblock; everything else stays on the
    // default Node environment.
    include: [
      "lib/**/*.test.ts",
      "lib/**/*.test.tsx",
      "app/**/*.test.ts",
      "app/**/*.test.tsx",
      "components/**/*.test.tsx",
    ],
    setupFiles: ["./vitest.setup.ts"],
    exclude: [
      "**/node_modules/**",
      "**/.next/**",
      "e2e/**",
      "**/.claude/worktrees/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
});
