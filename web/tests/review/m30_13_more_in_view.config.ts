// Probe from review of m30/13-site-leads-with-gear; runs m30_13_more_in_view.spec.ts.
// From web/, after `npm run build`:
// `WEB_E2E_PORT=<port> npx playwright test -c tests/review/m30_13_more_in_view.config.ts`
import { defineConfig, devices } from "@playwright/test";

import base from "../../playwright.config";

export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: "m30_13_*.spec.ts",
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"] } }],
  // `next start` runs from web/, two folders up from this file.
  webServer: base.webServer && !Array.isArray(base.webServer) ? { ...base.webServer, cwd: "../.." } : base.webServer,
});
