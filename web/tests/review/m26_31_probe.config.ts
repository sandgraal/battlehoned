import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  root: fileURLToPath(new URL("../..", import.meta.url)),
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("../../src", import.meta.url)),
      "server-only": fileURLToPath(new URL("../unit/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/review/m26_31*.test.ts"],
    environment: "node",
  },
});
