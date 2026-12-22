import { defineConfig, devices } from "@playwright/test";

// Runs the built site in Cloudflare's local Workers runtime (astro preview).
// Locally, the send_email binding writes each message to .cloudflare/tmp/email
// instead of sending it, and Turnstile uses Cloudflare's always-pass test keys:
//   site key: PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA (at build time)
//   secret:   TURNSTILE_SECRET=1x0000000000000000000000000000000AA (in .dev.vars)
const PORT = 4329;

export default defineConfig({
  testDir: "tests",
  fullyParallel: false, // tests read the shared local email outbox
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // --ignore-lock keeps the server in the foreground (Astro backgrounds it when run by an agent).
    command: `astro preview --port ${PORT} --ignore-lock`,
    url: `http://localhost:${PORT}/contact`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
