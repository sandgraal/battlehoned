import { defineConfig, devices } from "@playwright/test";

// Smoke tests against the built app (`next start`), rendering from the
// constructed fixtures: the Supabase variables are emptied for the server,
// and the Blizzard client is set to an unusable value, so no test reaches a
// live service (ADR-0012).
const PORT = Number(process.env.WEB_E2E_PORT ?? 3107);

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 1,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `npx next start -H 127.0.0.1 -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
      // Not a usable client: a developer's .env.local can never make e2e ask Blizzard.
      BLIZZARD_CLIENT_ID: "none",
      BLIZZARD_CLIENT_SECRET: "none",
    },
  },
});
