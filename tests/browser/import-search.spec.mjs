import { expect, test } from '@playwright/test';
import { button } from './comment-support.mjs';
import { createBoardByApi, openAtStartView, registerByApi } from './support.mjs';

test('« Importer » retrouve un type de fichier par son nom, son extension ou un mot voisin', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Noé Import');
  await openAtStartView(page, await createBoardByApi(page, 'Import'));
  await button(page, 'Importer').click();
  const panel = page.locator('#import-panel');
  const field = panel.getByRole('searchbox', { name: 'Rechercher un type de fichier' });
  const actions = panel.locator('.tool-panel__action');
  await expect(field).toBeFocused();
  const all = await actions.count();
  expect(all).toBeGreaterThan(5);
  // Entrée sans recherche ne lance rien.
  await field.press('Enter');
  await expect(panel).toBeVisible();
  await field.fill('xlsx');
  await expect(actions.filter({ hasText: 'Classeur Excel' })).toBeVisible();
  await expect(actions.filter({ hasText: 'Mermaid' })).toHaveCount(0);
  if (process.env.SHOTS) await page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.SHOTS}/import-1440.png` }));
  await field.fill('SCHEMA');
  await expect(actions).toHaveText([/Diagramme Mermaid/u, /Page Draw\.io/u]);
  await field.fill('zzz');
  await expect(panel.getByRole('status')).toHaveText('Aucun type de fichier trouvé.');
  await button(panel, 'Effacer la recherche').click();
  await expect(actions).toHaveCount(all);
  await expect(field).toBeFocused();
  await field.press('ArrowDown');
  await expect(actions.first()).toBeFocused();
  await field.fill('mermaid');
  await field.press('Enter');
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: /Mermaid/u })).toBeVisible();
});

test('sur téléphone, le panneau « Importer » n’ouvre pas le clavier de l’écran', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await registerByApi(page, 'Noé Poche');
    await openAtStartView(page, await createBoardByApi(page, 'Import au doigt'));
    await button(page, 'Plus d’outils').tap();
    await button(page, 'Importer').tap();
    const field = page.getByRole('searchbox', { name: 'Rechercher un type de fichier' });
    await expect(field).toBeVisible();
    if (process.env.SHOTS) await page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.SHOTS}/import-390.png` }));
    await field.fill('photo');
    await expect(page.locator('#import-panel .tool-panel__action')).toHaveText([/^Image/u]);
  } finally { await context.close(); }
});
