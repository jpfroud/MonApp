// Parcours navigateur avec le Chromium déjà présent dans le conteneur.
// MONAPP_TEST_PORT=43xx pnpm exec playwright test -c scripts/agent/playwright.config.mjs tests/browser/<fichier>
import { existsSync } from 'node:fs';
import base from '../../playwright.config.mjs';

const installed = '/opt/pw-browsers/chromium';
const launchOptions = existsSync(installed) ? { executablePath: installed } : {};

export default {
  ...base,
  testDir: '../../tests/browser',
  outputDir: `../../.local/test-results/${process.env.MONAPP_TEST_PORT ?? 4174}`,
  use: { ...base.use, trace: 'off', actionTimeout: Number(process.env.MONAPP_ACTION_TIMEOUT ?? 0) },
  projects: base.projects.filter(({ name }) => name === 'chromium').map(project => ({ ...project, use: { ...project.use, launchOptions } })),
  webServer: { ...base.webServer, cwd: '../..' },
};
