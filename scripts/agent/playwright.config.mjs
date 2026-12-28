// Parcours navigateur avec le Chromium déjà présent dans le conteneur, ou avec Firefox et WebKit (scripts/agent/engines.sh).
// CANEVIF_TEST_PORT=70xx [CANEVIF_BROWSER=firefox] pnpm exec playwright test -c scripts/agent/playwright.config.mjs tests/browser/<fichier>
import { existsSync, globSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// La configuration commune ne déclare Firefox et WebKit que sur demande, au moment où elle est lue.
process.env.CANEVIF_ALL_BROWSERS = '1';
const { default: base } = await import('../../playwright.config.mjs');
const browser = process.env.CANEVIF_BROWSER || 'chromium';

// Sans langue UTF-8, Chromium remplace un nom de fichier accentué par « download ».
if (!process.env.LC_ALL) process.env.LC_ALL = 'C.UTF-8';
// Mêmes polices et même rendu du texte qu’en CI.
process.env.FONTCONFIG_FILE ??= fileURLToPath(new URL('./fonts.conf', import.meta.url));
// La CI joue la version sans fenêtre de Chromium, plus stricte que le navigateur complet : elle refuse par exemple la copie sans autorisation.
const installed = [globSync('/opt/pw-browsers/chromium_headless_shell-*/*/chrome-headless-shell').sort().at(-1), '/opt/pw-browsers/chromium'].find(path => path && existsSync(path));
const launchOptions = browser === 'chromium' && installed ? { executablePath: installed } : {};

export default {
  ...base,
  testDir: `../../${process.env.CANEVIF_TEST_DIR ?? 'tests/browser'}`,
  outputDir: `../../.local/test-results/${process.env.CANEVIF_TEST_PORT ?? 4174}`,
  use: { ...base.use, trace: 'off', actionTimeout: Number(process.env.CANEVIF_ACTION_TIMEOUT ?? 0) },
  projects: base.projects.filter(({ name }) => name === browser).map(project => ({ ...project, use: { ...project.use, launchOptions } })),
  webServer: { ...base.webServer, cwd: '../..' },
};
