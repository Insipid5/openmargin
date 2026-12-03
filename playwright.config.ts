import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3210);
const authPort = port + 1;
const baseURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${port}`;
/** Where the test servers keep their databases. Set E2E_DATA_DIR to run two suites side by side. */
const dataDir = process.env.E2E_DATA_DIR ?? "./data";
/**
 * E2E_DATABASE_URL (a Postgres server, e.g. postgres://postgres:postgres@localhost:5432) runs both test
 * servers on real Postgres instead of PGlite, each in its own database (created beforehand:
 * openmargin_e2e_demo and openmargin_e2e_auth). postgres-js is stricter than PGlite about parameters.
 */
const pgBase = process.env.E2E_DATABASE_URL?.replace(/\/+$/, "");
const dbEnv = (name: string): Record<string, string> => (pgBase ? { DATABASE_URL: `${pgBase}/openmargin_e2e_${name}` } : {});

/** A password-protected server with real (generated) store data, for the auth tests. */
export const AUTH_BASE_URL = `http://127.0.0.1:${authPort}`;
export const AUTH_PASSWORD = "e2e-password-long-enough";

/**
 * End-to-end tests run against the production build:
 * - the public, read-only demo (most tests), and
 * - a password-protected install seeded with the same store (e2e/auth.spec.ts).
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL, viewport: { width: 1440, height: 900 }, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command: `npx next start -H 127.0.0.1 -p ${port}`,
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          env: { DEMO: "true", DATA_DIR: `${dataDir}/e2e`, NEXT_TELEMETRY_DISABLED: "1", ...dbEnv("demo") },
        },
        {
          command: `npx tsx --conditions=react-server scripts/seed-demo.ts --force --saved-connections && npx next start -H 127.0.0.1 -p ${authPort}`,
          url: `${AUTH_BASE_URL}/api/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
          env: {
            DEMO: "false",
            DATA_DIR: `${dataDir}/e2e-auth`,
            ADMIN_PASSWORD: AUTH_PASSWORD,
            APP_SECRET: "e2e-app-secret-0123456789abcdefghijklmnopqrstuvwxyz",
            NEXT_TELEMETRY_DISABLED: "1",
            ...dbEnv("auth"),
          },
        },
      ],
});
