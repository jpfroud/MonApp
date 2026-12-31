import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const formats = [
  ['Tableau Canevif (JSON)', 'Importer un tableau'],
  ['Mermaid', 'Importer un diagramme Mermaid'],
  ['PowerPoint', 'Importer une présentation PowerPoint'],
  ['Visio', 'Importer un dessin Visio'],
  ['Draw.io', 'Importer un dessin Draw.io'],
  ['PDF', 'Importer un PDF'],
  ['Depuis Mural', 'Venir de Mural'],
  ['Diagrammes en lot', 'Importer des diagrammes en lot'],
];
const button = (view, name) => view.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });

async function openImport(trigger) {
  if (await trigger.getAttribute('aria-expanded') === 'false') await trigger.press('Enter');
  await trigger.page().getByRole('menuitem', { name: 'Importer', exact: true }).press('Enter');
}

test('library import exposes seven formats and restores keyboard focus at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Camille Bibliothèque');
  await page.goto('/');

  await expect(button(page, 'Nouveau tableau')).toBeVisible();
  const trigger = button(page, 'Autres créations');
  const creations = page.getByRole('menu', { name: 'Autres créations', exact: true });
  const chooser = dialog(page, 'Choisir un format d’import');
  await trigger.press('Enter');
  await expect(creations.getByRole('menuitem')).toHaveText(['Tableau vierge', 'Partir d’un modèle', 'Nouveau salon', 'Importer', 'Venir de Mural']);
  await openImport(trigger);
  await expect(chooser.locator('.library-import-choices button')).toHaveText(formats.map(([label]) => label));
  await expect(button(chooser, formats[0][0])).toBeFocused();
  const bounds = await chooser.boundingBox();
  expect(bounds).toBeTruthy();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);

  await page.keyboard.press('Escape');
  await expect(chooser).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await openImport(trigger);
  await button(chooser, 'Annuler').press('Enter');
  await expect(chooser).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('each library format retains its own dialog and cancels without creating a board', async ({ page }) => {
  await registerByApi(page, 'Camille Formats');
  await page.goto('/');
  const trigger = button(page, 'Autres créations');
  const chooser = dialog(page, 'Choisir un format d’import');
  const writes = [];
  page.on('request', request => {
    if (request.method() === 'POST' && /^\/api\/boards\/import(?:-batch)?$/u.test(new URL(request.url()).pathname)) writes.push(request);
  });
  for (const [label, title] of formats) {
    await openImport(trigger);
    await button(chooser, label).press('Enter');
    await expect(chooser).toHaveCount(0);
    const selected = dialog(page, title);
    await expect(selected).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(selected).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  expect(writes).toEqual([]);
  const response = await page.request.get('/api/boards');
  expect(response.ok()).toBe(true);
  expect((await response.json()).boards).toEqual([]);
});
