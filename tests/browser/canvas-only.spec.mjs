import { expect, test } from '@playwright/test';
import { contextCommand, createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

test('focus mode keeps local editing available and Escape restores the bars and the entry', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await registerByApi(page, 'Malo Canevas');
  const id = await createBoardByApi(page, 'Canevas seul');
  const snapshot = () => page.request.get(`/api/boards/${id}`).then(response => response.json());
  const before = await snapshot();
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const chrome = [page.locator('.board-actions'), page.getByRole('group', { name: 'Présence : 1 personne', exact: true }),
    button(page, 'Options du tableau'), button(page, 'Augmenter le zoom'), button(page, 'Tout afficher (0)')];
  const canvas = page.getByTestId('board-canvas');
  const focusMode = button(page, 'Mode concentration');
  const active = page.getByRole('button', { name: 'Mode concentration', exact: true, pressed: true });
  for (const bar of chrome) await expect(bar).toBeVisible();
  await expect(active).toHaveCount(0);
  await focusMode.press('Enter', { timeout: 5000 });
  for (const bar of chrome) await expect(bar).toBeHidden();
  await expect(page.getByRole('toolbar', { name: 'Outils de tableau' })).toBeVisible();
  await expect(canvas).toBeFocused();
  await expect(active).toBeVisible();
  expect((await snapshot()).revision).toBe(before.revision);

  await canvas.dblclick({ position: { x: 290, y: 280 } });
  await page.getByTestId('canvas-text-editor').fill('Éditer avec le canevas seul');
  await page.getByTestId('canvas-text-editor').press('Escape');
  await expect.poll(async () => (await snapshot()).objects).toEqual([
    expect.objectContaining({ type: 'sticky', text: 'Éditer avec le canevas seul' }),
  ]);
  await expect(active).toBeVisible();
  await canvas.press('Escape');
  await canvas.press('Escape');
  for (const bar of chrome) await expect(bar).toBeVisible();
  await expect(active).toHaveCount(0);
  await expect(focusMode).toBeFocused();
});

test('a reader can restore the compact controls and open a keyboard search', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 820 } });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Canevas'), registerByApi(reader, 'Camille Lecture')]);
    const id = await createBoardByApi(page, 'Canevas en lecture');
    await grantByApi(page, id, email, 'viewer');
    await reader.goto(`/?board=${id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const focusMode = button(reader, 'Mode concentration');
    const active = reader.getByRole('button', { name: 'Mode concentration', exact: true, pressed: true });
    const fit = button(reader, 'Tout afficher (0)');
    await focusMode.click({ timeout: 5000 });
    await expect(active).toBeInViewport();
    await expect(fit).toBeHidden();
    await active.click();
    await expect(active).toHaveCount(0);
    await expect(focusMode).toBeInViewport();
    await expect(fit).toBeVisible();
    await focusMode.click();
    await expect(active).toBeVisible();
    await reader.getByTestId('board-canvas').press('Control+f');
    await expect(reader.getByRole('searchbox', { name: 'Rechercher un objet' })).toBeFocused();
    await expect(active).toHaveCount(0);
    // L’accès se lit près du titre, et dans la fiche de présence.
    await expect(reader.getByRole('banner').getByText('Lecture seule', { exact: true })).toBeVisible();
    await button(reader, 'Fermer le volet').click();
    await button(reader, 'Camille Lecture (vous)').click();
    await expect(reader.getByRole('menu', { name: 'Vos options de présence', exact: true })).toBeVisible();
    await expect(reader.locator('.presence-card')).toHaveText(/\(vous\)Lecteur$/u);
  } finally { await context.close(); }
});

test('le mode concentration réduit la barre, range le reste dans « Plus d’outils » et s’annonce à l’entrée et à la sortie', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Malo Concentration');
  const id = await createBoardByApi(page, 'Concentration');
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const bar = page.getByRole('toolbar', { name: 'Outils de tableau' });
  const names = () => bar.getByRole('button').evaluateAll(all => all.map(item => item.getAttribute('aria-label')));
  const whole = await names();
  await canvas.press('Shift+F');
  await expect(page.getByText('Mode concentration. Appuyez sur Échap pour retrouver les barres.')).toBeVisible();
  await expect.poll(names).toEqual(['Sélection (V)', 'Déplacer la vue (H)', 'Post-it (N)', 'Formes et connecteurs', 'Icônes', 'Dessiner (D)', 'Plus d’outils']);
  await page.screenshot({ path: test.info().outputPath('concentration.png') });
  await button(bar, 'Plus d’outils').click();
  const more = page.getByRole('group', { name: 'Plus d’outils', exact: true });
  for (const name of ['Texte', 'Images', 'Carte mentale', 'Tableaux et zones', 'Importer']) await expect(more.getByRole('button', { name, exact: true })).toBeVisible();
  await more.getByRole('button', { name: 'Tableaux et zones' }).click();
  await expect(page.getByRole('group', { name: 'Tableaux et zones', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await canvas.focus();
  await canvas.press('Shift+F');
  await expect(page.getByText('Mode concentration terminé.')).toBeVisible();
  await expect.poll(names).toEqual(whole);
  expect((await (await page.request.get(`/api/boards/${id}`)).json()).objects).toEqual([]);
});

test('le clic droit sur le fond annule, importe et ouvre le verrouillage', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Malo Fond');
  const id = await createBoardByApi(page, 'Clic droit');
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const menu = page.getByRole('menu', { name: 'Actions du tableau', exact: true });
  const open = () => canvas.click({ button: 'right', position: { x: 600, y: 300 } });
  const objects = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.length;
  await open();
  await expect(await contextCommand(menu, 'Annuler')).toBeDisabled();
  await (await contextCommand(menu, 'Ajouter une zone')).click();
  await expect.poll(objects).toBe(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await canvas.click({ button: 'right', position: { x: 300, y: 200 } });
  await page.screenshot({ path: test.info().outputPath('fond.png') });
  await (await contextCommand(menu, 'Annuler')).click();
  await expect.poll(objects).toBe(0);
  await open();
  await (await contextCommand(menu, 'Fichiers du tableau', 'Importer')).click();
  await expect(page.getByRole('dialog', { name: /Fichiers/u })).toBeVisible();
  await page.keyboard.press('Escape');
  await open();
  await (await contextCommand(menu, 'Verrouiller des objets…')).click();
  await expect(page.getByRole('dialog', { name: 'Verrouiller des objets', exact: true })).toBeVisible();
});
