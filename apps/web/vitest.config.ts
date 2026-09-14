import { defineConfig } from "vitest/config";

export default defineConfig({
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
