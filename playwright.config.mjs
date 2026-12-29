import { randomUUID } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

// Le serveur reçoit un chemin : par le pont de tests/postgres/with.sh, il désigne une base neuve du PostgreSQL jetable.
// Un dossier par parcours (CANEVIF_TEST_FOLDER), effacé ensuite, fait partir sa base : une longue passe ne les garde pas toutes.
if (!process.env.CANEVIF_TEST_POSTGRES) throw new Error('Les parcours demandent PostgreSQL : pnpm test:e2e, ou tests/postgres/with.sh playwright test');
const port = Number(process.env.CANEVIF_TEST_PORT ?? 4174);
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
    ...(process.env.CANEVIF_ALL_BROWSERS === '1' ? [
      { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
      { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    ] : []),
  ],
  webServer: {
    command: 'node server/index.mjs',
    url: `${baseURL}/api/health`,
    timeout: 20_000,
    // Un seul serveur sert tous les parcours, chacun avec ses propres comptes.
    env: { PORT: String(port), HOST: '127.0.0.1', CANEVIF_REGISTRATIONS_PER_NETWORK: '10000', CANEVIF_DB: `${process.env.CANEVIF_TEST_FOLDER ?? '.local'}/qa-${randomUUID()}.sqlite` },
  },
});
