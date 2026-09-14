import path from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  // Mirror the `@/*` path alias from tsconfig.json so route handlers and
  // components can be unit-tested with the same imports they ship with.
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, ".") },
  },
  test: {
    // Playwright owns `e2e/`; Vitest owns unit tests next to the code.
    include: ["lib/**/*.test.ts", "app/**/*.test.ts"],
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
