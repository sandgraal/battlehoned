// Probe from review of m26/15-web-practice; runs the review probes in this
// folder, which the unit config's include does not reach:
//   npx vitest run --config tests/review/vitest.config.ts
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("../../src", import.meta.url)) },
  },
  test: {
    root: fileURLToPath(new URL("../..", import.meta.url)),
    include: ["tests/review/**/*.test.ts"],
    environment: "node",
  },
});
