// Probe from review of m31/18-stay-signed-in; runs m31_18_switch_character_on_home.spec.ts.
// From web/, after `npm run build`:
// `WEB_E2E_PORT=<port> npx playwright test -c tests/review/m31_18_switch_character_on_home.config.ts`
import { defineConfig, devices } from "@playwright/test";

import base from "../../playwright.config";

export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: "m31_18_*.spec.ts",
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"] } }],
  // `next start` runs from web/, two folders up from this file.
  webServer: base.webServer && !Array.isArray(base.webServer) ? { ...base.webServer, cwd: "../.." } : base.webServer,
});
