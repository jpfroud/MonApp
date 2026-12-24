import { randomUUID } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.MONAPP_TEST_PORT ?? 4174);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/browser',
  timeout: 70_000,
  expect: { timeout: 7500 },
  workers: 1,
  reporter: 'list',
  // Canevif suit la langue du navigateur : ces parcours lisent le français.
  use: { baseURL, locale: 'fr-FR', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    ...(process.env.MONAPP_ALL_BROWSERS === '1' ? [
      { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
      { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    ] : []),
  ],
  webServer: {
    command: 'node server/index.mjs',
    url: `${baseURL}/api/health`,
    timeout: 20_000,
    env: { PORT: String(port), HOST: '127.0.0.1', MONAPP_DB: `.local/qa-${randomUUID()}.sqlite` },
  },
});
