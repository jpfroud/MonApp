import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { createStore } from '../../server/store.mjs';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { manageOrganization } from './home-support.mjs';
import { registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const list = (page, name) => page.getByRole('list', { name, exact: true });

async function look(page, name, { axe = true } = {}) {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    if (axe) {
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(violations.map(({ id, nodes }) => [id, ...nodes.map(({ html }) => html)])).toEqual([]);
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png`, fullPage: true });
  }
}

async function installation(browser, names, { installed = true } = {}) {
  const database = await temporaryDatabase();
  createStore(database.path).close();
  if (installed) await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, { legacyDrained: true, rollbackReady: true });
  const app = await startServer(database.path);
  const contexts = [];
  const close = async () => { await Promise.all(contexts.map(context => context.close())); await app.close(); await database.close(); };
  try {
    const pages = [];
    for (const name of names) {
      const context = await browser.newContext({ baseURL: app.url, viewport: { width: 1440, height: 844 } });
      contexts.push(context);
      const page = await context.newPage();
      await registerByApi(page, name);
      pages.push(page);
    }
    return { pages, close };
  } catch (error) { await close(); throw error; }
}

test('a space made visible receives a request, its owner sees it in the bell and accepts it', async ({ browser, browserName }) => {
  test.setTimeout(90_000);
  const { pages: [owner, lina], close } = await installation(browser, ['Camille Martin', 'Lina Petit']);
  try {
    await owner.request.post('/api/organizations', { data: { name: 'Studio Horizon' } });
    await lina.goto('/#compte=espaces');
    await expect(lina.getByRole('heading', { name: 'Aucun espace pour l’instant', exact: true })).toBeVisible();
    await expect(lina.locator('body')).not.toContainText('Studio Horizon');
    await owner.goto('/');
    await manageOrganization(owner, { label: 'Studio Horizon' }, 'Membres');
    const settings = owner.getByRole('region', { name: 'Rejoindre l’espace', exact: true });
    await expect(settings.getByRole('radio', { name: /Sur invitation seulement/u })).toBeChecked();
    await expect(button(settings, 'Enregistrer')).toBeDisabled();
    await settings.getByRole('radio', { name: /Visible, sur demande/u }).check();
    await button(settings, 'Enregistrer').click();
    await expect(settings.getByRole('status').filter({ hasText: 'Réglage enregistré.' })).toBeVisible();

    await lina.reload();
    const offered = list(lina, 'Espaces à rejoindre').getByRole('listitem');
    await expect(offered).toContainText('1 membre · Propriétaire : Camille Martin');
    await look(lina, 'a-rejoindre');
    await button(offered, 'Demander à rejoindre Studio Horizon').click();
    await expect(offered).toContainText('Demande envoyée, en attente de réponse.');

    await owner.getByRole('button', { name: /^Activité/u }).click();
    const bell = owner.getByRole('dialog', { name: 'Activité', exact: true });
    await expect(bell).toContainText('1 demande à examiner');
    await look(owner, 'cloche');
    await bell.getByRole('link', { name: /Studio Horizon/u }).click();
    await expect(bell).toHaveCount(0);
    const request = list(owner, 'Demandes pour rejoindre l’espace').getByRole('listitem');
    await expect(request).toContainText('Lina Petit');
    // Axe fait tomber le Firefox des essais sur cette page, comme dans mural-import ; Chromium et WebKit la vérifient, et le parcours continue ici.
    await look(owner, 'demandes', { axe: browserName !== 'firefox' });
    await button(request, 'Accepter la demande de Lina Petit').click();
    await expect(settings.getByRole('status').filter({ hasText: 'Lina Petit est maintenant membre de l’espace.' })).toBeVisible();
    await expect(owner.getByRole('table', { name: 'Membres de l’espace', exact: true })).toContainText('Lina Petit');
    await lina.reload();
    await expect(list(lina, 'Mes espaces')).toContainText('Studio Horizon');
    await expect(list(lina, 'Espaces à rejoindre')).toHaveCount(0);

    await settings.getByRole('radio', { name: /Visible, entrée libre/u }).check();
    await button(settings, 'Enregistrer').click();
    await expect(settings.getByRole('status').filter({ hasText: 'Réglage enregistré.' })).toBeVisible();
  } finally { await close(); }
});

test('each kind of notice has its own switch, and the owner reads who arrived', async ({ browser }) => {
  test.setTimeout(60_000);
  const { pages: [owner, lina], close } = await installation(browser, ['Camille Martin', 'Lina Petit']);
  try {
    const { board } = await (await owner.request.post('/api/boards', { data: { name: 'Atelier' } })).json();
    const { token } = await (await owner.request.post(`/api/boards/${board.id}/invite`, { data: { role: 'editor' } })).json();
    expect((await lina.request.post('/api/invites/redeem', { data: { token } })).status()).toBe(200);
    await owner.goto('/');
    await owner.getByRole('button', { name: /^Activité/u }).click();
    const bell = owner.getByRole('dialog', { name: 'Activité', exact: true });
    await bell.getByRole('button', { name: /Lina Petit a rejoint votre tableau par votre invitation/u }).click();
    await expect(owner).toHaveURL(new RegExp(board.id, 'u'));

    await lina.goto('/#compte=notifications');
    await expect(lina.getByRole('checkbox')).toHaveCount(7);
    const mention = lina.getByRole('checkbox', { name: 'Mention, dans Canevif', exact: true });
    await mention.uncheck();
    await expect(lina.getByRole('status').filter({ hasText: 'Préférences enregistrées.' })).toBeVisible();
    await look(lina, 'grille');
    await lina.reload();
    await expect(mention).not.toBeChecked();
    await expect(lina.getByRole('checkbox', { name: 'Réponse, dans Canevif', exact: true })).toBeChecked();
  } finally { await close(); }
});

test('without the option, the pages stay as they were', async ({ browser }) => {
  const { pages: [owner], close } = await installation(browser, ['Camille Martin'], { installed: false });
  try {
    await owner.request.post('/api/organizations', { data: { name: 'Studio Horizon' } });
    await owner.goto('/#compte=notifications');
    await expect(owner.getByRole('checkbox')).toHaveCount(1);
    await expect(owner.getByRole('table')).not.toContainText('Nommé animateur');
    await owner.goto('/');
    await manageOrganization(owner, { label: 'Studio Horizon' }, 'Membres');
    await expect(owner.getByRole('table', { name: 'Membres de l’espace', exact: true })).toBeVisible();
    await expect(owner.getByRole('region', { name: 'Rejoindre l’espace', exact: true })).toHaveCount(0);
  } finally { await close(); }
});
