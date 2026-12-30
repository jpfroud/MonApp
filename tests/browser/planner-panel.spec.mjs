// Volet d’un planificateur : ouvert depuis sa barre, il règle le titre et les colonnes sans couvrir le planificateur.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { plannersOf } from '../../server/planner.mjs';
import { grantByApi, openAtStartView, registerByApi, selectFromSearch, undoReady, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
test.beforeEach(({ page }) => withoutGuides(page));

async function placed(page) {
  await registerByApi(page, 'Anne Volet');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Volet', objects: [] } })).json();
  await openAtStartView(page, id);
  await page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }).getByRole('button', { name: /Tableaux et zones/u }).click();
  await page.getByRole('button', { name: 'Planificateur', exact: true }).click();
  const planner = async () => plannersOf((await (await page.request.get(`/api/boards/${id}`)).json()).objects)[0];
  await expect.poll(async () => Boolean(await planner())).toBe(true);
  const settings = page.getByRole('button', { name: 'Titre et colonnes', exact: true });
  await expect(settings).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Fermer le volet', exact: true })).toHaveCount(0);
  await settings.click();
  await expect(settings).toHaveAttribute('aria-pressed', 'true');
  return { id, planner, titles: async () => (await planner()).columns.map(({ text }) => text) };
}

test('depuis la barre, le volet nomme le planificateur, range ses colonnes et en ajoute', async ({ page }) => {
  const { planner, titles } = await placed(page);
  const panel = page.getByRole('region', { name: 'Planificateur', exact: true });
  await expect(panel).toBeVisible();
  const before = await titles();
  await panel.getByRole('textbox', { name: 'Titre du planificateur', exact: true }).fill('Lancement');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await planner()).zone.text).toBe('Lancement');
  const second = panel.getByRole('textbox', { name: 'Nom de la colonne 2', exact: true });
  await second.fill('En route');
  await second.press('Tab');
  await expect.poll(titles).toEqual([before[0], 'En route', ...before.slice(2)]);
  await panel.getByRole('button', { name: 'Déplacer En route à gauche', exact: true }).click();
  await expect.poll(titles).toEqual(['En route', before[0], ...before.slice(2)]);
  await undoReady(page);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(titles).toEqual([before[0], 'En route', ...before.slice(2)]);
  await panel.getByRole('button', { name: 'Ajouter une colonne', exact: true }).click();
  await expect.poll(async () => (await titles()).length).toBe(before.length + 1);
  await expect(panel.getByRole('textbox', { name: 'Nom de la colonne 4', exact: true })).toBeFocused();
  await page.keyboard.type('Reporté');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await titles()).at(-1)).toBe('Reporté');
  await page.screenshot({ path: test.info().outputPath('volet.png') });
});

test('un lecteur voit les noms sans pouvoir les changer', async ({ page, browser, baseURL }) => {
  const { id, planner } = await placed(page);
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  try {
    const reader = await context.newPage();
    await withoutGuides(reader);
    await grantByApi(page, id, await registerByApi(reader, 'Lou Lecture'), 'viewer');
    await openAtStartView(reader, id, { x: 0, y: 0, zoom: 1 }, page);
    const { zone } = await planner();
    await selectFromSearch(reader, zone.text, { properties: true });
    const panel = reader.getByRole('region', { name: 'Planificateur', exact: true });
    await expect(panel.getByRole('textbox', { name: 'Titre du planificateur', exact: true })).toHaveAttribute('readonly', '');
    await expect(panel.getByRole('button')).toHaveCount(0);
  } finally { await context.close(); }
});

test('un nom de colonne changé par une autre personne pendant la frappe n’est pas écrasé', async ({ page, context }) => {
  const { id, titles } = await placed(page);
  const other = await context.newPage();
  await withoutGuides(other);
  await openAtStartView(other, id);
  await selectFromSearch(other, (await titles())[0], { properties: true });
  const name = view => view.getByRole('region', { name: 'Planificateur', exact: true }).getByRole('textbox', { name: 'Nom de la colonne 1', exact: true });
  await name(page).fill('Fait par Anne');
  await name(other).fill('Livré');
  await name(other).press('Enter');
  await expect.poll(async () => (await titles())[0]).toBe('Livré');
  await page.waitForTimeout(400);
  await name(page).press('Enter');
  await page.waitForTimeout(1_200);
  expect((await titles())[0]).toContain('Livré');
});
