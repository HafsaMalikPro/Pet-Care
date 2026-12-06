import { defineConfig, devices } from '@playwright/test';

/**
 * E2E against real servers (API + worker + web) and a seeded database (demo clinic + vet).
 * Locally: start the stack yourself, then `pnpm test:e2e`. In CI, E2E_START_SERVERS=1 starts the built apps.
 */
const start = process.env.E2E_START_SERVERS === '1';
const backendEnv = { ...process.env, PORT: '4000' } as Record<string, string>;

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000', trace: 'retain-on-failure', screenshot: 'only-on-failure',
    // Production rehearsal: TLS from a local CA the browser does not trust (Node-side requests use NODE_EXTRA_CA_CERTS).
    ignoreHTTPSErrors: process.env.E2E_IGNORE_HTTPS_ERRORS === '1',
  },
  // E2E_CHANNEL=chrome runs the installed Google Chrome instead of the bundled Chromium.
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], ...(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {}) } }],
  webServer: start ? [
    { command: 'node dist/main.js', cwd: '../backend', url: 'http://localhost:4000/api/v1/health/ready', env: backendEnv, timeout: 120_000, reuseExistingServer: false },
    { command: 'node dist/worker.js', cwd: '../backend', env: backendEnv, wait: { stdout: /PetCare worker started/ }, timeout: 120_000, reuseExistingServer: false },
    { command: 'node_modules/.bin/next start -p 3000', url: 'http://localhost:3000', env: { ...process.env, API_INTERNAL_URL: 'http://localhost:4000' } as Record<string, string>, timeout: 120_000, reuseExistingServer: false },
  ] : undefined,
});
