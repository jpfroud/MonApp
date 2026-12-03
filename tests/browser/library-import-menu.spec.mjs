import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const formats = [
  ['Tableau Canevif (JSON)', 'Importer un tableau'],
  ['Mermaid', 'Importer un diagramme Mermaid'],
  ['PowerPoint', 'Importer une présentation PowerPoint'],
  ['Visio', 'Importer un dessin Visio'],
  ['Draw.io', 'Importer un dessin Draw.io'],
  ['PDF', 'Importer un PDF'],
  ['Diagrammes en lot', 'Importer des diagrammes en lot'],
];
const button = (view, name) => view.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });

test('library import exposes seven formats and restores keyboard focus at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Camille Bibliothèque');
  await page.goto('/');

  const actions = page.locator('.library-actions');
  await expect(actions.getByRole('button')).toHaveText([
    'Rechercher dans les contenus', 'Tableaux archivés', 'Importer', 'Nouveau tableau',
  ]);
  const create = button(actions, 'Nouveau tableau');
  await expect(create).toHaveClass(/\bbutton-primary\b/u);
  const trigger = button(actions, 'Importer');
  const chooser = dialog(page, 'Choisir un format d’import');
  await trigger.press('Enter');
  await expect(chooser.locator('.library-import-choices button')).toHaveText(formats.map(([label]) => label));
  await expect(button(chooser, formats[0][0])).toBeFocused();
  const bounds = await chooser.boundingBox();
  expect(bounds).toBeTruthy();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);

  await page.keyboard.press('Escape');
  await expect(chooser).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.press('Enter');
  await button(chooser, 'Annuler').press('Enter');
  await expect(chooser).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('each library format retains its own dialog and cancels without creating a board', async ({ page }) => {
  await registerByApi(page, 'Camille Formats');
  await page.goto('/');
  const trigger = button(page, 'Importer');
  const chooser = dialog(page, 'Choisir un format d’import');
  const writes = [];
  page.on('request', request => {
    if (request.method() === 'POST' && /^\/api\/boards\/import(?:-batch)?$/u.test(new URL(request.url()).pathname)) writes.push(request);
  });
  for (const [label, title] of formats) {
    await trigger.press('Enter');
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
